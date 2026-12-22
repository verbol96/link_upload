const {
    User, Order, Photo, File, Token, Settings, SettingEditor,
    Expense, LogUser, MyFileDraft, MyFileFolder, MyFileItem, WalletRequest, WalletGrant, WalletEvent, sequelize
} = require('../models/models');

// Порядок восстановления: родители перед дочерними таблицами.
const backupModels = [
    ['user', User],
    ['order', Order],
    ['photo', Photo],
    ['file', File],
    ['token', Token],
    ['settings', Settings],
    ['settingEditor', SettingEditor],
    ['expense', Expense],
    ['logUser', LogUser],
    ['myFileDraft', MyFileDraft],
    ['myFileFolder', MyFileFolder],
    ['myFileItem', MyFileItem],
    ['walletRequest', WalletRequest],
    ['walletGrant', WalletGrant],
    ['walletEvent', WalletEvent]
];

async function createDatabaseBackup() {
    const included = new Set(backupModels.map(([, model]) => model));
    for (const model of Object.values(sequelize.models)) {
        if (!included.has(model)) {
            throw new Error(`Модель ${model.name} отсутствует в списке резервного копирования`);
        }
    }

    return sequelize.transaction(
        { isolationLevel: 'REPEATABLE READ', readOnly: true },
        async transaction => {
            const data = {};
            for (const [key, model] of backupModels) {
                data[key] = await model.findAll({ raw: true, transaction });
            }
            return data;
        }
    );
}

module.exports = { backupModels, createDatabaseBackup };
