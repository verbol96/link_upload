const fs = require('fs/promises');
const convert = require('heic-convert');

async function main() {
    const [input, output, quality] = process.argv.slice(2);
    const buffer = await fs.readFile(input);
    const jpeg = await convert({ buffer, format: 'JPEG', quality: Number(quality) / 100 });
    await fs.writeFile(output, Buffer.from(jpeg));
}

main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
});
