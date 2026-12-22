#!/usr/bin/env python3
"""Build the bundled 5,000-item English–Russian study lexicon from OpenRussian CSVs.
OpenRussian is CC BY-SA 4.0. The archive is pinned to its upstream commit.
"""
import csv, hashlib, io, json, re, sys, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
import tempfile
CACHE = Path(tempfile.gettempdir())
ARCHIVE = CACHE / 'devenglish-openrussian-source.zip'
URL = 'https://codeload.github.com/Badestrand/russian-dictionary/zip/50e210c4803237779cb562bc1abcea529066031c'
ARCHIVE_SHA256 = '0d9df19555ad13c3fe99ccd0c5b3fce59a8a7dfa55af500baf8eb779141d3a16'
CMU_ARCHIVE = CACHE / 'devenglish-cmudict-source.zip'
CMU_URL = 'https://codeload.github.com/cmusphinx/cmudict/zip/74790861f652b15e4ac49015a90074ad62a27690'
CMU_ARCHIVE_SHA256 = '42889766614f5d9961b3185e38dc2407bc9802c6d9c454dfd4336e496a102445'

def sha256_file(path):
    digest = hashlib.sha256()
    with open(path, 'rb') as source:
        for chunk in iter(lambda: source.read(1024 * 1024), b''):
            digest.update(chunk)
    return digest.hexdigest()

def ensure_pinned_archive(path, url, expected_sha256, description):
    if path.exists() and sha256_file(path) != expected_sha256:
        path.unlink()
    if not path.exists():
        print(f'Downloading {description}…')
        urllib.request.urlretrieve(url, path)
    actual_sha256 = sha256_file(path)
    if actual_sha256 != expected_sha256:
        path.unlink(missing_ok=True)
        raise SystemExit(f'{description} checksum mismatch: expected {expected_sha256}, got {actual_sha256}')

ensure_pinned_archive(ARCHIVE, URL, ARCHIVE_SHA256, 'OpenRussian CSV archive')
ensure_pinned_archive(CMU_ARCHIVE, CMU_URL, CMU_ARCHIVE_SHA256, 'CMU Pronouncing Dictionary')

# Build candidate meanings from Russian headwords and their published English glosses.
parts = {'nouns':'noun', 'verbs':'verb', 'adjectives':'adjective', 'others':'other'}
candidates = {}
with zipfile.ZipFile(ARCHIVE) as archive:
    prefix = next(n.split('/')[0] + '/' for n in archive.namelist() if n.endswith('/nouns.csv'))
    for filename, pos in parts.items():
        with archive.open(prefix + filename + '.csv') as raw:
            reader = csv.DictReader(io.TextIOWrapper(raw, encoding='utf-8'), delimiter='\t')
            for row in reader:
                ru = (row.get('bare') or '').replace("'", '').strip()
                if not ru:
                    continue
                glosses = row.get('translations_en', '')
                # Each semicolon/comma-separated gloss is independently searchable.
                for gloss in re.split(r'[;,]', glosses):
                    value = re.sub(r'\([^)]*\)', ' ', gloss)
                    value = re.sub(r'\[[^]]*\]', ' ', value)
                    value = re.sub(r'[^A-Za-z -]', ' ', value)
                    value = re.sub(r'\s+', ' ', value).strip(' -').lower()
                    if not value or len(value) > 48 or len(value.split()) > 5:
                        continue
                    if len(re.sub('[^a-z]', '', value)) < 2 or value.startswith(('to be ', 'to do ')):
                        continue
                    # Reject dictionary editorial fragments and overly long definitions.
                    if value in {'etc', 'and so on', 'for example', 'or something'}:
                        continue
                    entry = {'word': value, 'translation': ru, 'partOfSpeech': pos}
                    # Prefer a single-word lemma, then shorter definitions and richer glosses.
                    rank = (0 if len(value.split()) == 1 else 1, len(value.split()), len(value), pos != 'other')
                    old = candidates.get(value)
                    if old is None or rank < old[0]:
                        candidates[value] = (rank, entry)

# CMUdict pronunciations are converted from ARPAbet to IPA for the English prompts.
# Broad American IPA based on CMUdict; length marks, stress marks and sound symbols
# follow the transcription conventions supplied for DevEnglish.
arpabet_to_ipa = {'AA':'ɑː', 'AE':'æ', 'AH':'ʌ', 'AO':'ɔː', 'AW':'aʊ', 'AY':'aɪ', 'B':'b', 'CH':'ʧ', 'D':'d', 'DH':'ð', 'EH':'e', 'ER':'ɜːr', 'EY':'eɪ', 'F':'f', 'G':'ɡ', 'HH':'h', 'IH':'ɪ', 'IY':'iː', 'JH':'ʤ', 'K':'k', 'L':'l', 'M':'m', 'N':'n', 'NG':'ŋ', 'OW':'oʊ', 'OY':'ɔɪ', 'P':'p', 'R':'r', 'S':'s', 'SH':'ʃ', 'T':'t', 'TH':'θ', 'UH':'ʊ', 'UW':'uː', 'V':'v', 'W':'w', 'Y':'j', 'Z':'z', 'ZH':'ʒ'}
cmu = {}
with zipfile.ZipFile(CMU_ARCHIVE) as archive:
    dict_path = next(name for name in archive.namelist() if name.endswith('/cmudict.dict'))
    for line in archive.read(dict_path).decode('latin-1').splitlines():
        fields = line.strip().split()
        if len(fields) > 1:
            key = re.sub(r'\(\d+\)$', '', fields[0].lower())
            cmu.setdefault(key, fields[1:])

def arpabet_ipa(phonemes):
    syllables, onset_and_coda = [], ''
    vowels = {'AA','AE','AH','AO','AW','AY','EH','ER','EY','IH','IY','OW','OY','UH','UW'}
    for phoneme in phonemes:
        code = re.sub(r'\d$', '', phoneme)
        stress = phoneme[-1] if phoneme[-1:].isdigit() else ''
        vowel = {'AH':'ə' if stress == '0' else 'ʌ', 'ER':'ər' if stress == '0' else 'ɜːr'}.get(code, arpabet_to_ipa.get(code, ''))
        onset_and_coda += vowel
        if code in vowels:
            if stress == '1': onset_and_coda = 'ˈ' + onset_and_coda
            elif stress == '2': onset_and_coda = 'ˌ' + onset_and_coda
            syllables.append(onset_and_coda)
            onset_and_coda = ''
    if onset_and_coda:
        if syllables: syllables[-1] += onset_and_coda
        else: syllables.append(onset_and_coda)
    return '[' + ''.join(syllables) + ']'

contractions = {"i'm":"i am", "you're":"you are", "we're":"we are", "they're":"they are", "it's":"it is", "that's":"that is", "what's":"what is", "let's":"let us", "i'd":"i would", "i'll":"i will", "don't":"do not", "can't":"cannot", "couldn't":"could not", "what's":"what is"}
def ipa_for(text):
    expanded = text.lower()
    for short, full in contractions.items():
        expanded = re.sub(r'(?<![a-z])' + re.escape(short) + r'(?![a-z])', full, expanded)
    tokens = re.findall(r'[a-z]+', expanded)
    spoken = []
    for token in tokens:
        phonemes = cmu.get(token)
        if phonemes:
            spoken.append(arpabet_ipa(phonemes))
        else:
            # Clearly marked fallback when a proper-noun or rare form is absent from CMUdict.
            approx = token.replace('tion','ʃən').replace('tch','ʧ').replace('sh','ʃ').replace('ch','ʧ').replace('th','θ').replace('ph','f').replace('ng','ŋ').replace('ee','iː').replace('oo','uː').replace('ou','aʊ').replace('ow','aʊ').replace('igh','aɪ').replace('ai','eɪ').replace('ay','eɪ').replace('oi','ɔɪ').replace('oy','ɔɪ').replace('ea','iː').replace('y','i').replace('a','æ').replace('e','e').replace('i','ɪ').replace('o','ɑ').replace('u','ʌ')
            spoken.append('[' + approx + ']')
    return ' '.join(spoken), ('cmudict' if tokens and all(cmu.get(t) for t in tokens) else 'approximate')

# Hand-curated everyday phrases supplement the upstream headword dictionary.
core_phrases = json.loads((ROOT / 'data' / 'core-phrases.json').read_text(encoding='utf-8'))
phrase_map = {}
for english, russian in core_phrases:
    word = english.lower().strip()
    if ' ' in word:
        phrase_map[word] = {'word': word, 'translation': russian, 'partOfSpeech': 'phrase', 'domain': 'conversation'}
developer_items = json.loads((ROOT / 'data' / 'developer-vocabulary.json').read_text(encoding='utf-8'))
developer_words = []
for item in developer_items:
    item['domain'] = 'developer'
    if item['partOfSpeech'] == 'phrase':
        phrase_map[item['word']] = item
    else:
        developer_words.append(item)

# CSV order is OpenRussian's frequency-oriented ordering; preserve it to keep common
# vocabulary in the bundle rather than selecting an arbitrary alphabetical slice.
words = [x[1] for x in candidates.values() if ' ' not in x[1]['word']]
phrases = [x[1] for x in candidates.values() if ' ' in x[1]['word']]
for item in phrases:
    word = item['word']
    # Gloss fragments and broken contractions are not useful flashcard prompts.
    if word.startswith(('a ', 'an ', 'the ', 'to ')) or re.search(r'\b[a-z] s\b|\b[a-z] t\b', word):
        continue
    if word not in phrase_map:
        item['partOfSpeech'] = 'phrase'
        item['domain'] = 'general'
        phrase_map[word] = item

tech_words = {item['word'] for item in developer_words}
selected_words = developer_words + [item for item in words if item['word'] not in tech_words][:4000 - len(developer_words)]
selected_phrases = list(phrase_map.values())[:1000]
if len(selected_phrases) < 1000:
    selected_phrases += [x for x in phrases if x['word'] not in phrase_map][:1000 - len(selected_phrases)]
selected = selected_words + selected_phrases
if len(selected) < 5000:
    selected += words[4000:4000 + (5000 - len(selected))]
if len(selected) < 5000:
    raise SystemExit(f'Only {len(selected)} unique usable entries found')
selected = selected[:5000]
# Stable, readable ordering for study lists and predictable builds.
selected.sort(key=lambda x: x['word'])
for i, item in enumerate(selected, 1):
    item['id'] = i
    item['example'] = ''
    item['ipa'], item['ipaSource'] = ipa_for(item['word'])
payload = json.dumps(selected, ensure_ascii=False, separators=(',', ':'))
(ROOT / 'data' / 'vocabulary.json').write_text(payload + '\n', encoding='utf-8')
(ROOT / 'data' / 'vocabulary.js').write_text('window.VOCABULARY_DATA = ' + payload + ';\n', encoding='utf-8')
print(f'Wrote {len(selected)} entries: {sum(x["partOfSpeech"] == "phrase" for x in selected)} phrases, {sum(x["partOfSpeech"] != "phrase" for x in selected)} words')
