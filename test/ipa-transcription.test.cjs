const test = require('node:test');
const assert = require('node:assert/strict');
const vocabulary = require('../data/vocabulary.json');

const entries = new Map(vocabulary.map(item => [item.word, item]));

test('IPA transcription follows the supplied vowel, length and stress notation', () => {
  const expected = {
    sheep: '[ˈʃiːp]',
    ship: '[ˈʃɪp]',
    bed: '[ˈbed]',
    cat: '[ˈkæt]',
    car: '[ˈkɑːr]',
    door: '[ˈdɔːr]',
    book: '[ˈbʊk]',
    cup: '[ˈkʌp]',
    bird: '[ˈbɜːrd]',
    mother: '[ˈmʌðər]',
    day: '[ˈdeɪ]',
    boy: '[ˈbɔɪ]',
    computer: '[kəˈmpjuːtər]'
  };
  for (const [word, transcription] of Object.entries(expected)) {
    assert.equal(entries.get(word)?.ipa, transcription, `unexpected AmE IPA for ${word}`);
    assert.equal(entries.get(word)?.ipaSource, 'cmudict', `expected source pronunciation for ${word}`);
  }
});

test('transcription keeps primary and secondary stress and the English dental fricatives', () => {
  assert.equal(entries.get('api')?.ipa, '[ˌeɪˌpiːˈaɪ]');
  assert.equal(entries.get('thank you')?.ipa, '[ˈθæŋk] [ˈjuː]');
  assert.equal(entries.get('mother')?.ipa, '[ˈmʌðər]');
});
