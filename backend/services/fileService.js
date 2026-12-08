const fs = require('fs');
const path = require('path');
require('dotenv').config();

const ROOT_FOLDER_ID = '00000000-0000-0000-0000-000000000000';
const fail = (status, message) => { throw Object.assign(new Error(message), { status }); };

function safeName(name) {
    if (typeof name !== 'string' || !name.trim() || name === '.' || name === '..' || name.startsWith('.link-delete-')
        || /[/\\:\x00-\x1f\x7f]/.test(name) || Buffer.byteLength(name) > 255) {
        fail(400, 'Недопустимое имя файла или папки');
    }
    return name;
}

function relativeDirectory(value) {
    // Старые записи загрузки в корневую папку могут начинаться с одного "/".
    const directory = value || '';
    if (typeof directory !== 'string' || directory === '/' || directory.startsWith('//')) {
        fail(400, 'Недопустимый путь');
    }
    const relative = directory.replace(/^\//, '');
    if (relative) relative.split('/').forEach(safeName);
    return relative;
}

function storageRoot() {
    const configured = process.env.FILEPATH;
    if (!configured || !path.isAbsolute(configured)) fail(500, 'Не настроен FILEPATH');
    const root = path.resolve(configured);
    if (root === path.parse(root).root || !fs.lstatSync(root).isDirectory()) fail(403, 'Недопустимый каталог хранилища');
    return fs.realpathSync(root);
}

function resolvePath(directory, name, { allowMissing = false, directoryEntry = false } = {}) {
    let current = storageRoot();
    const relative = relativeDirectory(directory);
    const parts = relative ? relative.split('/') : [];
    if (name !== undefined) parts.push(safeName(name));
    for (let index = 0; index < parts.length; index++) {
        current = path.join(current, parts[index]);
        const leaf = index === parts.length - 1;
        const stat = fs.lstatSync(current, { throwIfNoEntry: false });
        if (!stat) {
            if (allowMissing) return path.join(current, ...parts.slice(index + 1));
            fail(404, 'Файл или папка отсутствует на диске');
        }
        const expectedDirectory = directoryEntry || !leaf || name === undefined;
        if (stat.isSymbolicLink() || (expectedDirectory ? !stat.isDirectory() : !stat.isFile())) {
            fail(403, 'Недопустимый путь в хранилище');
        }
    }
    return current;
}

function entryPath(file, allowMissing = false) {
    return resolvePath(file.path, safeName(file.name), { allowMissing, directoryEntry: file.type === 'dir' });
}

function directoryOf(folder) {
    if (folder.type !== 'dir') fail(400, 'Указанный объект не является папкой');
    return [relativeDirectory(folder.path), safeName(folder.name)].filter(Boolean).join('/');
}

function createdDir(name, directory = '', occupied = new Set()) {
    safeName(name);
    const parent = resolvePath(directory);
    for (let index = 0; ; index++) {
        const candidate = index ? `${name}(${index})` : name;
        if (occupied.has(candidate)) continue;
        const fullPath = path.join(parent, safeName(candidate));
        try {
            fs.mkdirSync(fullPath);
            return { path: fullPath, name: candidate };
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
    }
}

function fileType(name) {
    const extension = path.extname(name).slice(1).toLowerCase();
    return extension && extension !== 'dir' ? extension : 'file';
}

async function writeFile(directory, name, data, occupied = new Set()) {
    safeName(name);
    const parent = resolvePath(directory);
    const { name: stem, ext } = path.parse(name);
    for (let index = 0; ; index++) {
        const candidate = index ? `${stem} (${index})${ext}` : name;
        if (occupied.has(candidate)) continue;
        const fullPath = path.join(parent, safeName(candidate));
        let handle;
        try {
            handle = await fs.promises.open(fullPath, fs.constants.O_WRONLY | fs.constants.O_CREAT | fs.constants.O_EXCL | fs.constants.O_NOFOLLOW, 0o640);
        } catch (error) {
            if (error.code === 'EEXIST') continue;
            throw error;
        }
        try {
            await handle.writeFile(data);
            return { name: candidate, path: fullPath };
        } catch (error) {
            await fs.promises.unlink(fullPath);
            throw error;
        } finally {
            await handle.close();
        }
    }
}

function stageRemoval(files, { all = false } = {}) {
    if (!all && !files.length) return { finish() {}, restore() {} };
    const root = storageRoot();
    const sources = all
        ? fs.readdirSync(root).filter(name => !name.startsWith('.link-delete-')).map(name => path.join(root, name))
        : files.map(file => entryPath(file, true)).filter(file => fs.lstatSync(file, { throwIfNoEntry: false }));
    const staging = fs.mkdtempSync(path.join(root, '.link-delete-'));
    const manifest = path.join(staging, 'manifest.json');
    const entries = sources.map((source, index) => ({ source: path.relative(root, source), staged: String(index) }));
    const sync = (file, data) => {
        const fd = fs.openSync(file, data === undefined ? 'r' : 'wx', 0o600);
        try {
            if (data !== undefined) fs.writeFileSync(fd, data);
            fs.fsyncSync(fd);
        } finally {
            fs.closeSync(fd);
        }
    };
    try {
        sync(manifest, JSON.stringify({ version: 1, entries }));
        sync(staging);
        sync(root);
    } catch (error) {
        fs.rmSync(staging, { recursive: true, force: true });
        throw error;
    }

    const moved = [];
    const parents = new Set(sources.map(source => path.dirname(source)));
    function restore() {
        for (const [source, target] of moved.reverse()) {
            if (fs.lstatSync(source, { throwIfNoEntry: false })) fail(500, 'Не удалось вернуть файлы из временной папки');
            fs.renameSync(target, source);
        }
        for (const parent of parents) sync(parent);
        sync(staging);
        fs.unlinkSync(manifest);
        fs.rmdirSync(staging);
    }
    try {
        for (const { source: relative, staged } of entries) {
            const source = path.join(root, relative);
            const target = path.join(staging, staged);
            fs.renameSync(source, target);
            moved.push([source, target]);
        }
        for (const parent of parents) sync(parent);
        sync(staging);
    } catch (error) {
        restore();
        throw error;
    }
    return {
        restore,
        finish() {
            for (const [, target] of moved) fs.rmSync(target, { recursive: true, force: true });
            fs.unlinkSync(manifest);
            fs.rmdirSync(staging);
        }
    };
}

module.exports = { ROOT_FOLDER_ID, safeName, relativeDirectory, resolvePath, entryPath, directoryOf, createdDir, fileType, writeFile, stageRemoval, fail };
