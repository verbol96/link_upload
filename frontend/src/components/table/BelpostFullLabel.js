import { toast } from 'sonner';
import labelTemplate from './belpost-label-template.png';

const ones = ['','один','два','три','четыре','пять','шесть','семь','восемь','девять'];
const teens = ['десять','одиннадцать','двенадцать','тринадцать','четырнадцать','пятнадцать','шестнадцать','семнадцать','восемнадцать','девятнадцать'];
const tens = ['','','двадцать','тридцать','сорок','пятьдесят','шестьдесят','семьдесят','восемьдесят','девяносто'];
const hundreds = ['','сто','двести','триста','четыреста','пятьсот','шестьсот','семьсот','восемьсот','девятьсот'];
const scales = [
    null, ['тысяча', 'тысячи', 'тысяч'], ['миллион', 'миллиона', 'миллионов'], ['миллиард', 'миллиарда', 'миллиардов'],
];

function rublesInWords(rubles) {
    if (!rubles) return 'ноль';
    const parts = [];
    for (let scale = 0; rubles > 0; scale++) {
        const group = rubles % 1000;
        rubles = Math.floor(rubles / 1000);
        if (!group) continue;
        const last = group % 100;
        const digit = last % 10;
        const unit = scale === 1 && digit < 3 ? ['', 'одна', 'две'][digit] : ones[digit];
        const quantity = last >= 10 && last < 20 ? teens[last - 10] : [tens[Math.floor(last / 10)], unit].join(' ');
        const noun = scales[scale]?.[last >= 11 && last <= 14 ? 2 : digit === 1 ? 0 : digit >= 2 && digit <= 4 ? 1 : 2];
        parts.unshift([hundreds[Math.floor(group / 100)], quantity, noun].filter(Boolean).join(' ').trim());
    }
    const result = parts.join(' ').replace(/\s+/g, ' ');
    return result[0].toUpperCase() + result.slice(1);
}

function amount(value) {
    const match = /^(\d{1,12})(?:[.,](\d{1,2}))?$/.exec(String(value ?? '').trim());
    return { rubles: Number(match?.[1] || 0), kopecks: (match?.[2] || '').padEnd(2, '0') };
}

function splitAddress(address, measure) {
    const text = String(address ?? '').trim().replace(/\s+/g, ' ');
    const words = text.split(' ');
    if (words.length < 2 || measure(text, 14) <= 224) return [text, ''];
    let count = 1;
    while (count < words.length && measure(words.slice(0, count + 1).join(' '), 14) <= 224) count++;
    return [words.slice(0, count).join(' '), words.slice(count).join(' ')];
}

// Прямоугольники с подписями в системе координат исходного бланка.
const captionRegions = [
    [65, 61, 259, 73], [51, 101, 263, 111], [17, 121, 261, 132],
    [17, 141, 261, 151], [17, 160, 261, 169], [14, 169, 263, 207],
    [272, 29, 543, 45],
    [302, 211, 538, 222], [310, 249, 538, 258], [274, 291, 541, 302],
    [274, 315, 539, 326], [274, 333, 539, 341],
    [361, 342, 543, 357],
];

function clearCaptions(pixels, width, height) {
    const { data } = pixels;
    for (const [left, top, right, bottom] of captionRegions) {
        for (let y = Math.floor(top * height / 368); y < Math.ceil(bottom * height / 368); y++) {
            for (let x = Math.floor(left * width / 543); x < Math.ceil(right * width / 543); x++) {
                const index = (y * width + x) * 4;
                // Восстанавливаем белую бумагу и серую полосу по границам бланка.
                // Светлые буквы водяного знака на полосе сохраняем.
                const stripePosition = x * 543 / width + 1.26 * y * 368 / height;
                const onStripe = stripePosition >= 472 && stripePosition < 594;
                const shade = onStripe && data[index] < 245 ? 216 : 255;
                data[index] = data[index + 1] = data[index + 2] = shade;
            }
        }
    }
}

const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));
function prepareThermalBackground(background) {
    const canvas = background.ownerDocument.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 800;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;

    context.drawImage(background, 0, 0, canvas.width, canvas.height);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height);
    clearCaptions(pixels, canvas.width, canvas.height);

    // Упорядоченный растр сохраняет полутон, используя только чёрные и белые точки.
    const thresholds = [
        [0, 8, 2, 10],
        [12, 4, 14, 6],
        [3, 11, 1, 9],
        [15, 7, 13, 5],
    ];
    for (let y = 0; y < canvas.height; y++) {
        for (let x = 0; x < canvas.width; x++) {
            const index = (y * canvas.width + x) * 4;
            const shade = pixels.data[index] * 0.299 + pixels.data[index + 1] * 0.587 + pixels.data[index + 2] * 0.114;
            const cutoff = 100 + (thresholds[y % 4][x % 4] + 0.5) * 9;
            const ink = shade < cutoff ? 0 : 255;
            pixels.data[index] = ink;
            pixels.data[index + 1] = ink;
            pixels.data[index + 2] = ink;
        }
    }

    context.putImageData(pixels, 0, 0);
    canvas.setAttribute('aria-hidden', 'true');
    background.replaceWith(canvas);
}

export function printBelpostFullLabel(order) {
    const popup = window.open('', '', 'width=850,height=600');
    if (!popup) {
        toast.error('Разрешите всплывающие окна для печати ярлыка');
        return false;
    }

    const postcode = String(order.postcode || '').replace(/\D/g, '');
    const phoneDigits = String(order.phone || '').replace(/\D/g, '').replace(/^375(?=\d{9}$)/, '');
    const phoneMatch = /^(\d{2})(\d{7})$/.exec(phoneDigits);
    const phone = phoneMatch ? `+375 (${phoneMatch[1]}) ${phoneMatch[2]}` : order.phone;
    const context = document.createElement('canvas').getContext('2d');
    if (context) context.font = '700 100px Arial';
    const measure = (value, size) => context ? context.measureText(value).width * size / 100 : value.length * size * 0.63;
    const field = (value, x, y, width, maxSize = 12) => {
        const input = String(value ?? '').replace(/\s+/g, ' ').trim();
        if (!input) return '';
        const size = Math.min(maxSize, maxSize * (width - 1) / measure(input, maxSize));
        return `<span class="field" style="left:${x / 543 * 100}%;top:${y / 368 * 100}%;width:${width / 543 * 100}%;font-size:${size * 150 / 543}mm">${escape(input)}</span>`;
    };

    const amountFields = ({ rubles, kopecks }, x, y, wordsY) => [
        field(rubles, x, y, 465 - x), field(kopecks, 490, y, 18),
        field(rublesInWords(rubles), 277, wordsY, 184), field(kopecks, 490, wordsY, 20),
    ].join('');
    const [addressFirst, addressLast] = splitAddress(order.address, measure);
    const declared = amount(order.price);
    const cod = amount(order.type === 'R' ? order.price : 0);
    const shipping = amount(order.delivery);
    const imageUrl = new URL(labelTemplate, window.location.href).href;
    popup.document.write(`<!doctype html>
        <html lang="ru"><head><meta charset="utf-8"><title>Белпочта — ярлык 10 × 15 см</title>
        <style>
            @page { size: 150mm 100mm; margin: 0; }
            html, body { margin: 0; padding: 0; }
            main { position: relative; width: 150mm; height: 100mm; overflow: hidden; color: #000; }
            img, canvas { display: block; position: absolute; inset: 0; width: 100%; height: 100%; }
            canvas { image-rendering: pixelated; }
            .field { position: absolute; transform: translateY(-100%); text-align: center;
                font-family: Arial, sans-serif; font-weight: 700; line-height: 1; white-space: nowrap; overflow: hidden; }
        </style></head>
        <body><main>
            <img id="label-background" src="${escape(imageUrl)}" alt="">
            ${field('Верболь Виктор Юрьевич', 67, 59, 186, 16)}
            ${field('ул. Луговая, д.1, оф.9', 53, 99, 207)}
            ${field('231761 Скидель', 19, 118, 240, 16)}
            ${field('Гродненская область', 19, 158, 240)}
            ${amountFields(declared, 388, 68, 84)}
            ${amountFields(cod, 379, 106, 122)}
            ${(shipping.rubles || Number(shipping.kopecks)) ? field(`Пересылка: ${shipping.rubles},${shipping.kopecks} р`, 274, 151, 261) : ''}
            ${field(order.name, 312, 209, 224, 16)}
            ${field(addressFirst, 313, 247, 224, 14)}
            ${field(addressLast, 277, 265, 256, 14)}
            ${Array.from({ length: 6 }, (_, index) => field(postcode[index], 275 + index * 17.65, 285, 17.65, 14)).join('')}
            ${field(order.city, 384, 289, 148, 16)}
            ${field(order.district, 275, 313, 260)}
            ${field(order.region, 275, 331, 260)}
            ${field(phone, 366, 354, 170)}
            ${field(order.track, 20, 321, 225)}
        </main></body></html>`);
    popup.document.close();
    popup.onafterprint = () => popup.close();
    const background = popup.document.getElementById('label-background');
    const onMissing = () => {
        popup.close();
        toast.error('Не удалось загрузить бланк Белпочты');
    };
    const openPrint = () => {
        prepareThermalBackground(background);
        popup.focus();
        popup.print();
    };
    if (background.complete) {
        if (background.naturalWidth) openPrint();
        else onMissing();
    } else {
        background.addEventListener('load', openPrint, { once: true });
        background.addEventListener('error', onMissing, { once: true });
    }
    return true;
}
