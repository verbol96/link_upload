const { prepareImage } = require('./imageService');
const { detectHeads } = require('./headService');
const { detectPersons } = require('./personService');

const analyzeImage = async input => {

    const start = performance.now();

    const prepared = await prepareImage(input);

    const preparationTime = performance.now() - start;

    const headStart = performance.now();

    const headResult = await detectHeads(prepared);

    const headTime = performance.now() - headStart;

    const personStart = performance.now();

    const personResult = await detectPersons(prepared);

    const personTime = performance.now() - personStart;

    return {
        width: headResult.width,
        height: headResult.height,

        heads: headResult.heads,
        persons: personResult.persons,

        processingTime: {
            preparation: Math.round(preparationTime),
            heads: Math.round(headTime),
            persons: Math.round(personTime),
            total: Math.round(performance.now() - start)
        }
    };
};

module.exports = {
    analyzeImage
};