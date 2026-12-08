const fs = require('fs').promises;
const path = require('path');
const { randomUUID, createHash } = require('crypto');
const { spawn } = require('child_process');

const sshOptions = [
    '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes',
    '-o', 'ConnectTimeout=30', '-o', 'ServerAliveInterval=30',
    '-o', 'ServerAliveCountMax=3'
];

// Публикация и ротация выполняются под одной блокировкой на VPS.
const remoteScript = `set -euo pipefail
export LC_ALL=C
umask 077
cd -- "$1"
name=$2
expected=$3
exec 9>.rotation.lock
flock -w 300 9
actual=$(sha256sum -- "$name.part")
test "\${actual%% *}" = "$expected"
chmod 600 "$name.part"
mv -- "$name.part" "$name"
shopt -s nullglob
files=(link-db-*.json)
for ((i=0; i<\${#files[@]}-3; i++)); do
    rm -- "\${files[i]}"
done
`;

function run(command, args, input) {
    return new Promise((resolve, reject) => {
        const child = spawn(command, args, { stdio: ['pipe', 'inherit', 'inherit'] });
        child.on('error', reject);
        child.stdin.on('error', reject);
        child.on('close', code => {
            if (code === 0) resolve();
            else reject(new Error(`${command}: код завершения ${code}`));
        });
        child.stdin.end(input);
    });
}

async function backupDatabase() {
    // Загрузка .env до импорта моделей; не зависит от рабочего каталога cron.
    require('dotenv').config({ path: path.join(__dirname, '../.env') });
    const host = process.env.DB_BACKUP_SSH_HOST;
    const remoteDir = process.env.DB_BACKUP_REMOTE_DIR;
    const localDir = process.env.DB_BACKUP_LOCAL_DIR;
    if (!host || !/^[a-zA-Z0-9][a-zA-Z0-9_-]*$/.test(host)) {
        throw new Error('DB_BACKUP_SSH_HOST должен быть именем Host из ~/.ssh/config');
    }
    if (!remoteDir || !/^\/(?:[a-zA-Z0-9_-]+\/)*[a-zA-Z0-9_-]+$/.test(remoteDir)) {
        throw new Error('DB_BACKUP_REMOTE_DIR: нужен абсолютный путь без пробелов, точек и завершающего /');
    }
    if (!localDir || !path.isAbsolute(localDir)) {
        throw new Error('DB_BACKUP_LOCAL_DIR: нужен абсолютный путь вне публичных каталогов');
    }

    const { sequelize } = require('../models/models');
    let filePath;
    try {
        const { createDatabaseBackup } = require('../services/databaseBackup');
        const data = JSON.stringify(await createDatabaseBackup());
        const checksum = createHash('sha256').update(data).digest('hex');
        const name = `link-db-${new Date().toISOString().replace(/[:.]/g, '-')}-${randomUUID()}.json`;
        await fs.mkdir(localDir, { recursive: true, mode: 0o700 });
        filePath = path.join(localDir, name);
        await fs.writeFile(filePath, data, { mode: 0o600, flag: 'wx' });

        await run('scp', [...sshOptions, filePath, `${host}:${remoteDir}/${name}.part`]);
        await run('ssh', [...sshOptions, host,
            `bash -s -- '${remoteDir}' '${name}' '${checksum}'`], remoteScript);

        await fs.unlink(filePath);
        console.log(`[DB backup] Успешно: ${host}:${remoteDir}/${name}; локальный файл удалён`);
    } catch (error) {
        if (filePath) console.error(`[DB backup] Локальный файл сохранён: ${filePath}`);
        throw error;
    } finally {
        await sequelize.close();
    }
}

if (require.main === module) {
    backupDatabase().catch(error => {
        console.error('[DB backup] Ошибка:', error.message);
        process.exitCode = 1;
    });
}

module.exports = { backupDatabase, remoteScript };
