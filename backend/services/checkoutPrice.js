const { Settings } = require('../models/models');
const { cents } = require('./wallet');

const normalize = value => String(value ?? '').toLowerCase().replace(/[×х]/g, 'x').replace(/\s+/g, '');
const fail = message => { throw Object.assign(new Error(message), { status: 409 }); };

function linePrice(setting, count, copies) {
    if (!Number.isSafeInteger(count) || count < 0 || !Number.isSafeInteger(copies) || copies < 1) {
        fail('Некорректное количество фотографий или копий');
    }
    if (count === 0) return 0n;
    if (!setting || setting.price == null || !String(setting.price).trim()) {
        fail('Формат больше недоступен в прайсе. Проверьте состав заказа');
    }
    return BigInt(cents(String(setting.price).trim().replace(/^[.,]/, match => '0' + match))) * BigInt(count) * BigInt(copies);
}

const decimal = amount => `${amount / 100n}.${String(amount % 100n).padStart(2, '0')}`;

async function websitePrice(photos, giftPhotoId, transaction) {
    const settings = await Settings.scope('catalog').findAll({ attributes: ['type', 'title', 'price'], transaction });
    const gift = photos.find(photo => photo.id === giftPhotoId && photo.type === 'magnit' &&
        photo.format === '5x8' && photo.amount === 1 && photo.copies === 1);
    let gross = 0n;
    let photoCount = 0n;
    for (const photo of photos) {
        if (photo === gift) continue;
        const setting = settings.find(item => item.type === photo.type && item.title === photo.format);
        gross += linePrice(setting, photo.amount, photo.copies);
        if (photo.type === 'photo') photoCount += BigInt(photo.amount) * BigInt(photo.copies);
    }
    const factor = photoCount >= 500n ? 85n : photoCount >= 200n ? 90n : 100n;
    if (gift && (gross * factor + 50n) / 100n < 1000n) {
        const setting = settings.find(item => item.type === 'magnit' && item.title === gift.format);
        gross += linePrice(setting, 1, 1);
    }
    return decimal((gross * factor + 50n) / 100n);
}

async function draftPrice(folders, transaction) {
    const settings = await Settings.scope('catalog').findAll({ attributes: ['id', 'type', 'title', 'name', 'price'], transaction });
    let gross = 0n;
    for (const folder of folders) {
        const setting = folder.type === 'template'
            ? settings.find(item => item.type === 'photo' && item.title?.trim() === '<a6') ||
                settings.find(item => item.type === 'photo' && normalize(item.name).includes('другойдо10x15'))
            : settings.find(item => item.type === folder.type && item.id === folder.settingId) ||
                settings.find(item => item.type === folder.type && (
                    item.title === folder.format || item.name === folder.format || normalize(item.name) === normalize(folder.format)
                ));
        gross += linePrice(setting, folder.myFileItems.length, folder.copies || 1);
    }
    return decimal(gross);
}

module.exports = { websitePrice, draftPrice };
