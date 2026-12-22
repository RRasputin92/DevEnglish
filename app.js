(() => {
  'use strict';
  const words = Array.isArray(window.VOCABULARY_DATA) ? window.VOCABULARY_DATA : [];
  const byId = new Map(words.map(item => [item.id, item]));
  const STORAGE_KEY = 'devenglish-v2-progress';
  const today = () => new Date().toLocaleDateString('en-CA');
  const isoToday = today();
  const defaultState = { favorites: [], learned: [], streak: 0, lastStudy: '', dailyCards: 0, dailyDate: '', sessionCorrect: 0, tts: { mode: 'piper', endpoint: '', model: 'kokoro', externalVoice: 'af_heart', voice: 'en_US-lessac-medium', speed: 0.9 } };
  let state;
  try { state = { ...defaultState, ...JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}') }; }
  catch { state = { ...defaultState }; }
  state.favorites = Array.isArray(state.favorites) ? state.favorites : [];
  state.learned = Array.isArray(state.learned) ? state.learned : [];
  const savedTts = state.tts && typeof state.tts === 'object' ? state.tts : {};
  state.tts = { ...defaultState.tts, ...savedTts };
  if (!savedTts.mode) state.tts.mode = savedTts.endpoint ? 'endpoint' : 'piper';
  if (!/^en_(US|GB)-/.test(state.tts.voice || '')) state.tts.voice = defaultState.tts.voice;
  state.tts.externalVoice = savedTts.externalVoice || savedTts.voice || defaultState.tts.externalVoice;
  state.tts.speed = Math.max(0.7, Math.min(1.2, Number(state.tts.speed) || defaultState.tts.speed));
  let activeView = 'dashboard';
  let query = '';
  let filterType = 'all';
  let page = 1;
  let studyType = 'all';
  let direction = 'en-ru';
  let currentCard = null;
  let answerVisible = false;
  let sessionIndex = 0;
  let pendingPage = 1;
  let toastTimer;
  const PAGE_SIZE = 30;
  const $ = id => document.getElementById(id);
  const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const todayLabel = new Intl.DateTimeFormat('ru-RU', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date());

  function save() { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); refreshStats(); }
  function notify(message) {
    const toast = $('toast'); toast.textContent = message; toast.classList.add('show');
    clearTimeout(toastTimer); toastTimer = setTimeout(() => toast.classList.remove('show'), 2800);
  }
  function updateStreak() {
    if (state.lastStudy === isoToday) return;
    const yesterday = new Date(); yesterday.setDate(yesterday.getDate() - 1);
    state.streak = state.lastStudy === yesterday.toLocaleDateString('en-CA') ? (state.streak || 0) + 1 : 1;
    state.lastStudy = isoToday;
  }
  function refreshStats() {
    if (!state.dailyDate || state.dailyDate !== isoToday) { state.dailyDate = isoToday; state.dailyCards = 0; }
    $('favorite-count').textContent = state.favorites.length;
    $('favorites-stat').innerHTML = `${state.favorites.length} <span>карточек</span>`;
    $('favorites-heading-count').textContent = state.favorites.length;
    $('learned-stat').innerHTML = `${state.learned.length.toLocaleString('ru-RU')} <span>слов</span>`;
    $('learned-caption').textContent = state.learned.length ? 'Отличная работа — продолжай!' : 'Начни первую тренировку';
    $('streak-stat').textContent = state.streak || 0;
    $('sidebar-streak').textContent = state.streak || 0;
    $('today-learned').textContent = Math.min(state.dailyCards || 0, 10);
    $('today-progress').style.width = `${Math.min(100, (state.dailyCards || 0) * 10)}%`;
    $('session-correct').textContent = state.sessionCorrect || 0;
    document.querySelectorAll('.streak-dots i').forEach((dot, i) => dot.classList.toggle('on', i < Math.min(7, state.streak || 0)));
  }
  function showView(name) {
    if (!$(name + '-view')) return;
    activeView = name;
    document.querySelectorAll('.view').forEach(el => el.classList.toggle('active', el.id === name + '-view'));
    document.querySelectorAll('[data-nav]').forEach(el => el.classList.toggle('active', el.dataset.nav === name));
    $('page-title').textContent = ({ dashboard: 'Главная', study: 'Тренировка', dictionary: 'Словарь', favorites: 'Избранное' })[name];
    if (name === 'dictionary') renderDictionary();
    if (name === 'favorites') renderFavorites();
    if (name === 'study' && !currentCard) loadNextCard();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  document.querySelectorAll('[data-nav]').forEach(el => el.addEventListener('click', () => showView(el.dataset.nav)));

  function visibleItems() {
    const normalized = query.trim().toLocaleLowerCase('ru');
    return words.filter(item => {
      if (filterType === 'word' && item.partOfSpeech === 'phrase') return false;
      if (filterType === 'phrase' && item.partOfSpeech !== 'phrase') return false;
      if (filterType === 'developer' && item.domain !== 'developer') return false;
      if (filterType === 'favorite' && !state.favorites.includes(item.id)) return false;
      if (!normalized) return true;
      return item.word.toLocaleLowerCase('ru').includes(normalized) || item.translation.toLocaleLowerCase('ru').includes(normalized);
    });
  }
  function rowHtml(item) {
    const saved = state.favorites.includes(item.id);
    const phrase = item.partOfSpeech === 'phrase';
    const label = item.domain === 'developer' ? (phrase ? 'DEV-фраза' : 'DEV') : (phrase ? 'Фраза' : ({ noun: 'Сущ.', verb: 'Глаг.', adjective: 'Прил.', adverb: 'Нареч.', other: 'Другое' }[item.partOfSpeech] || item.partOfSpeech));
    return `<div class="word-row"><div class="word-en"><span title="${escapeHtml(item.word)}">${escapeHtml(item.word)}</span></div><div class="word-ipa" title="${item.ipaSource === 'approximate' ? 'Приблизительная IPA-транскрипция' : 'IPA, американский вариант произношения (AmE)'}">${escapeHtml(item.ipa)}</div><div class="word-ru" title="${escapeHtml(item.translation)}">${escapeHtml(item.translation)}</div><span class="type-pill ${phrase ? 'phrase' : ''} ${item.domain === 'developer' ? 'dev' : ''}">${escapeHtml(label)}</span><div class="row-actions"><button class="row-speak" data-speak="${item.id}" aria-label="Озвучить ${escapeHtml(item.word)}" title="Озвучить">▶</button><button class="row-favorite ${saved ? 'saved' : ''}" data-favorite="${item.id}" aria-label="${saved ? 'Убрать из' : 'Добавить в'} избранное">${saved ? '★' : '☆'}</button></div></div>`;
  }
  function bindRowActions(container) {
    container.querySelectorAll('[data-speak]').forEach(button => button.addEventListener('click', () => { const item = byId.get(Number(button.dataset.speak)); if (item) speak(item.word); }));
    container.querySelectorAll('[data-favorite]').forEach(button => button.addEventListener('click', () => toggleFavorite(Number(button.dataset.favorite))));
  }
  function renderDictionary() {
    const filtered = visibleItems();
    const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    page = Math.min(Math.max(1, page), pages);
    const start = (page - 1) * PAGE_SIZE;
    const list = $('word-list');
    list.innerHTML = filtered.slice(start, start + PAGE_SIZE).map(rowHtml).join('');
    bindRowActions(list);
    $('empty-state').classList.toggle('hidden', filtered.length > 0);
    $('results-count').textContent = `${filtered.length.toLocaleString('ru-RU')} ${plural(filtered.length, 'единица', 'единицы', 'единиц')}`;
    $('page-summary').textContent = filtered.length ? `Показано ${start + 1}–${Math.min(start + PAGE_SIZE, filtered.length)} из ${filtered.length.toLocaleString('ru-RU')}` : 'Показано 0 единиц';
    $('page-number').textContent = `${page} / ${pages}`;
    $('prev-page').disabled = page <= 1; $('next-page').disabled = page >= pages;
  }
  function renderFavorites() {
    const q = $('favorites-search').value.trim().toLocaleLowerCase('ru');
    const items = state.favorites.map(id => byId.get(id)).filter(Boolean).filter(item => !q || item.word.toLowerCase().includes(q) || item.translation.toLowerCase().includes(q));
    $('favorite-list').innerHTML = items.map(rowHtml).join('');
    bindRowActions($('favorite-list'));
    $('favorite-empty').classList.toggle('hidden', items.length > 0);
  }
  function plural(n, one, few, many) {
    const n10 = n % 10, n100 = n % 100;
    return n10 === 1 && n100 !== 11 ? one : n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14) ? few : many;
  }
  function toggleFavorite(id) {
    const index = state.favorites.indexOf(id);
    if (index >= 0) { state.favorites.splice(index, 1); notify('Убрано из избранного'); }
    else { state.favorites.unshift(id); notify('Сохранено в избранное'); }
    save();
    if (activeView === 'dictionary') renderDictionary();
    if (activeView === 'favorites') renderFavorites();
    if (currentCard?.id === id) updateStudyFavorite();
    updateDailySave();
  }
  function updateDailySave() {
    const btn = $('daily-save');
    if (!btn || !window.dailyCard) return;
    const saved = state.favorites.includes(window.dailyCard.id);
    btn.textContent = saved ? '★ Сохранено' : '☆ Сохранить';
  }
  function setDailyCard(index = Math.floor(Math.random() * Math.max(1, words.length))) {
    const phrases = words.filter(item => item.partOfSpeech === 'phrase');
    const daily = phrases[index % phrases.length];
    if (!daily) return;
    window.dailyCard = daily;
    $('daily-word').textContent = daily.word;
    $('daily-ipa').childNodes[0].textContent = `${daily.ipa} `;
    $('daily-translation').textContent = daily.translation;
    $('daily-ipa').querySelector('button').onclick = () => speak(daily.word);
    updateDailySave();
  }
  $('daily-next').addEventListener('click', () => setDailyCard(Math.floor(Math.random() * words.length)));
  $('daily-save').addEventListener('click', () => window.dailyCard && toggleFavorite(window.dailyCard.id));

  function getStudyPool() {
    return words.filter(item => studyType === 'all' || (studyType === 'phrase' ? item.partOfSpeech === 'phrase' : item.partOfSpeech !== 'phrase'));
  }
  function loadNextCard() {
    const pool = getStudyPool();
    if (!pool.length) return;
    let candidate = pool[Math.floor(Math.random() * pool.length)];
    if (pool.length > 1 && currentCard) {
      let tries = 0;
      while (candidate.id === currentCard.id && tries++ < 4) candidate = pool[Math.floor(Math.random() * pool.length)];
    }
    currentCard = candidate; answerVisible = false; sessionIndex++;
    $('session-index').textContent = sessionIndex;
    $('session-progress-text').textContent = `${state.dailyCards || 0} карточек сегодня`;
    $('session-track-fill').style.width = `${Math.min(100, (sessionIndex % 10) * 10 || (sessionIndex > 0 ? 100 : 0))}%`;
    $('card-category').textContent = candidate.partOfSpeech === 'phrase' ? 'РАЗГОВОРНАЯ ФРАЗА' : 'СЛОВО';
    $('card-category').style.color = candidate.partOfSpeech === 'phrase' ? '#936de0' : '#6574de';
    $('card-direction').textContent = direction === 'en-ru' ? 'АНГЛИЙСКИЙ' : 'РУССКИЙ';
    $('card-front').textContent = direction === 'en-ru' ? candidate.word : candidate.translation;
    $('card-ipa').textContent = direction === 'en-ru' ? candidate.ipa : 'Попробуй вспомнить английский вариант';
    $('card-ipa').classList.toggle('hidden', direction === 'ru-en');
    $('card-back').textContent = direction === 'en-ru' ? candidate.translation : candidate.word;
    $('card-answer').classList.add('hidden'); $('answer-actions').classList.add('hidden'); $('reveal-card').classList.remove('hidden');
    $('card-speak').onclick = () => speak(candidate.word);
    updateStudyFavorite();
  }
  function updateStudyFavorite() {
    if (!currentCard) return;
    const saved = state.favorites.includes(currentCard.id);
    $('study-favorite').textContent = saved ? '★' : '☆';
    $('study-favorite').classList.toggle('saved', saved);
  }
  function revealAnswer() {
    if (!currentCard || answerVisible) return;
    answerVisible = true; $('card-answer').classList.remove('hidden');
    if (direction === 'ru-en') {
      $('card-back').innerHTML = `${escapeHtml(currentCard.word)}<small style="display:block;font-size:12px;font-weight:500;color:#98a3b4;margin-top:5px">${escapeHtml(currentCard.ipa)}</small>`;
    }
    $('reveal-card').classList.add('hidden'); $('answer-actions').classList.remove('hidden');
  }
  function markCard(known) {
    if (!currentCard) return;
    updateStreak(); state.dailyDate = isoToday; state.dailyCards = (state.dailyCards || 0) + 1;
    if (known) {
      if (!state.learned.includes(currentCard.id)) state.learned.push(currentCard.id);
      state.sessionCorrect = (state.sessionCorrect || 0) + 1;
      notify('Отлично! Карточка засчитана как выученная.');
    } else notify('Добавь это слово в следующий круг повторения.');
    save(); loadNextCard();
  }
  document.querySelectorAll('[data-study-type]').forEach(button => button.addEventListener('click', () => {
    studyType = button.dataset.studyType;
    document.querySelectorAll('[data-study-type]').forEach(el => el.classList.toggle('active', el === button));
    currentCard = null; loadNextCard();
  }));
  document.querySelectorAll('[data-direction]').forEach(button => button.addEventListener('click', () => {
    direction = button.dataset.direction; document.querySelectorAll('[data-direction]').forEach(el => el.classList.toggle('selected', el === button));
    renderCurrentCard();
  }));
  function renderCurrentCard() {
    if (!currentCard) return;
    const card = currentCard;
    $('card-direction').textContent = direction === 'en-ru' ? 'АНГЛИЙСКИЙ' : 'РУССКИЙ';
    $('card-front').textContent = direction === 'en-ru' ? card.word : card.translation;
    $('card-ipa').textContent = direction === 'en-ru' ? card.ipa : 'Попробуй вспомнить английский вариант';
    $('card-ipa').classList.toggle('hidden', direction === 'ru-en');
    $('card-back').textContent = direction === 'en-ru' ? card.translation : card.word;
    $('card-answer').classList.add('hidden'); $('answer-actions').classList.add('hidden'); $('reveal-card').classList.remove('hidden');
    $('card-speak').onclick = () => speak(card.word);
  }
  $('reveal-card').addEventListener('click', revealAnswer);
  $('mark-known').addEventListener('click', () => markCard(true));
  $('mark-again').addEventListener('click', () => markCard(false));
  $('study-favorite').addEventListener('click', () => currentCard && toggleFavorite(currentCard.id));

  async function speak(text, settings = state.tts || {}) {
    const tts = { ...defaultState.tts, ...(settings || {}) };
    if (tts.mode === 'piper' && window.devEnglishPiper?.synthesize) {
      try {
        const storedModels = await window.devEnglishPiper.stored();
        if (!storedModels.includes(tts.voice)) notify('При первом воспроизведении скачается выбранная голосовая модель.');
        const blob = await window.devEnglishPiper.synthesize(text, tts.voice);
        const objectUrl = URL.createObjectURL(blob);
        const audio = new Audio(objectUrl);
        audio.playbackRate = tts.speed;
        audio.preservesPitch = true;
        audio.addEventListener('ended', () => URL.revokeObjectURL(objectUrl), { once: true });
        audio.addEventListener('error', () => URL.revokeObjectURL(objectUrl), { once: true });
        await audio.play(); return;
      } catch (error) {
        notify(`Piper недоступен: ${error.message || 'попробуйте подготовить выбранную модель в настройках'}`);
        if (!('speechSynthesis' in window)) return;
      }
    }
    if (tts.mode === 'endpoint' && tts.endpoint && window.devEnglish?.synthesize) {
      try {
        const result = await window.devEnglish.synthesize({ endpoint: tts.endpoint, model: tts.model, voice: tts.externalVoice, text });
        const audio = new Audio(`data:${result.type};base64,${result.data}`);
        audio.playbackRate = tts.speed;
        audio.preservesPitch = true;
        await audio.play(); return;
      } catch (error) { notify(`Локальная модель недоступна: ${error.message || 'используем голос системы'}`); }
    }
    if (!('speechSynthesis' in window)) { notify('На этом устройстве не найден системный голос.'); return; }
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = 'en-US'; utterance.rate = tts.speed; utterance.pitch = 1;
    const voices = window.speechSynthesis.getVoices();
    const englishVoice = voices.find(voice => /^en(-|_)/i.test(voice.lang) && /natural|neural|english|united states|united kingdom/i.test(`${voice.name} ${voice.lang}`)) || voices.find(voice => /^en(-|_)/i.test(voice.lang));
    if (englishVoice) utterance.voice = englishVoice;
    window.speechSynthesis.speak(utterance);
  }

  $('dict-search').addEventListener('input', e => { query = e.target.value; page = 1; renderDictionary(); });
  $('global-search').addEventListener('keydown', e => { if (e.key === 'Enter') { showView('dictionary'); query = e.target.value; $('dict-search').value = query; page = 1; renderDictionary(); } });
  $('global-search').addEventListener('input', e => { if (e.target.value.length >= 2) { query = e.target.value; showView('dictionary'); $('dict-search').value = query; page = 1; renderDictionary(); } });
  $('dict-search').addEventListener('keydown', e => { if (e.key === 'Escape') { e.target.value = ''; query = ''; renderDictionary(); } });
  document.querySelectorAll('#type-filters button').forEach(button => button.addEventListener('click', () => {
    filterType = button.dataset.type; page = 1; document.querySelectorAll('#type-filters button').forEach(el => el.classList.toggle('selected', el === button)); renderDictionary();
  }));
  $('prev-page').addEventListener('click', () => { page--; renderDictionary(); });
  $('next-page').addEventListener('click', () => { page++; renderDictionary(); });
  $('favorites-search').addEventListener('input', renderFavorites);
  document.addEventListener('keydown', e => {
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('global-search').focus(); }
    if (activeView === 'study' && e.code === 'Space' && !/INPUT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); answerVisible ? markCard(true) : revealAnswer(); }
    if (e.key === 'Escape') document.querySelectorAll('.modal-backdrop').forEach(modal => modal.classList.add('hidden'));
  });

  function openModal(id) { $(id).classList.remove('hidden'); }
  function closeModals() { document.querySelectorAll('.modal-backdrop').forEach(modal => modal.classList.add('hidden')); }
  $('open-settings').addEventListener('click', () => openModal('settings-modal'));
  $('top-settings').addEventListener('click', () => openModal('settings-modal'));
  $('show-credits').addEventListener('click', () => openModal('credits-modal'));
  document.querySelectorAll('[data-close-modal]').forEach(button => button.addEventListener('click', closeModals));
  document.querySelectorAll('.modal-backdrop').forEach(modal => modal.addEventListener('click', e => { if (e.target === modal) closeModals(); }));
  function readTtsForm() {
    return {
      mode: $('tts-engine').value,
      endpoint: $('tts-endpoint').value.trim(),
      model: $('tts-model').value.trim() || 'kokoro',
      externalVoice: $('tts-external-voice').value.trim() || 'af_heart',
      voice: $('tts-piper-voice').value,
      speed: Math.max(0.7, Math.min(1.2, Number($('tts-speed').value) || 0.9))
    };
  }
  function updateTtsEngineVisibility() {
    const mode = $('tts-engine').value;
    $('tts-piper-settings').classList.toggle('hidden', mode !== 'piper');
    $('tts-endpoint-settings').classList.toggle('hidden', mode !== 'endpoint');
  }
  async function updatePiperModelStatus() {
    const voiceId = $('tts-piper-voice').value;
    if (!window.devEnglishPiper || !window.devEnglish?.listPiperModels) {
      $('tts-model-status').textContent = 'Встроенный движок появится после запуска приложения через npm start.';
      $('tts-prepare').disabled = true; $('tts-remove').disabled = true;
      return;
    }
    try {
      const stored = await window.devEnglishPiper.stored();
      const ready = stored.includes(voiceId);
      $('tts-model-status').textContent = ready ? 'Модель хранится на устройстве и готова для офлайн-работы.' : 'Модель ещё не загружена. Для первой загрузки потребуется интернет.';
      $('tts-prepare').disabled = false; $('tts-remove').disabled = !ready;
      $('tts-prepare').textContent = ready ? 'Проверить модель' : 'Скачать модель';
    } catch (error) {
      $('tts-model-status').textContent = `Не удалось проверить хранилище моделей: ${error.message || 'ошибка доступа'}`;
      $('tts-prepare').disabled = true; $('tts-remove').disabled = true;
    }
  }
  $('tts-engine').addEventListener('change', updateTtsEngineVisibility);
  $('tts-piper-voice').addEventListener('change', updatePiperModelStatus);
  $('tts-speed').addEventListener('input', () => { $('tts-speed-value').textContent = `${Number($('tts-speed').value).toLocaleString('ru-RU')}×`; });
  $('tts-prepare').addEventListener('click', async () => {
    const voiceId = $('tts-piper-voice').value;
    $('tts-prepare').disabled = true; $('tts-model-status').textContent = 'Подготавливаем модель…';
    $('tts-download-progress').classList.remove('hidden'); $('tts-download-progress').value = 0;
    try {
      await window.devEnglishPiper.prepare(voiceId);
      $('tts-model-status').textContent = 'Модель сохранена на устройстве и доступна офлайн.';
      $('tts-download-progress').value = 100;
    } catch (error) {
      $('tts-model-status').textContent = error.message || 'Не удалось скачать голосовую модель.';
      notify('Не удалось подготовить модель Piper. Проверьте интернет и повторите попытку.');
    } finally {
      $('tts-download-progress').classList.add('hidden');
      await updatePiperModelStatus();
    }
  });
  $('tts-remove').addEventListener('click', async () => {
    const voiceId = $('tts-piper-voice').value;
    if (!window.confirm('Удалить скачанную модель этого голоса?')) return;
    $('tts-remove').disabled = true;
    try {
      await window.devEnglishPiper.remove(voiceId);
      $('tts-model-status').textContent = 'Модель удалена с устройства.';
      notify('Голосовая модель удалена.');
    } catch (error) { $('tts-model-status').textContent = error.message || 'Не удалось удалить модель.'; }
    await updatePiperModelStatus();
  });
  $('tts-test').addEventListener('click', () => speak('Hello! This is a voice preview for DevEnglish.', readTtsForm()));
  window.devEnglish?.onPiperModelProgress?.(progress => {
    if (!progress || progress.voiceId !== $('tts-piper-voice').value) return;
    if (progress.total > 0) {
      const percent = Math.max(0, Math.min(100, Math.round(progress.loaded * 100 / progress.total)));
      $('tts-download-progress').value = percent;
      $('tts-model-status').textContent = `Загрузка модели: ${percent}% (${(progress.loaded / 1048576).toFixed(1)} МБ)`;
    }
  });
  $('save-settings').addEventListener('click', () => {
    state.tts = readTtsForm();
    save(); closeModals();
    const message = state.tts.mode === 'piper' ? 'Настройки Piper сохранены.' : state.tts.mode === 'endpoint' ? 'Настройки локальной модели сохранены.' : 'Будет использован системный голос.';
    notify(message);
  });
  $('open-settings').addEventListener('click', updatePiperModelStatus);
  $('top-settings').addEventListener('click', updatePiperModelStatus);

  if (words.length !== 5000) notify(`Словарь загрузился не полностью (${words.length}/5000).`);
  $('today-date').textContent = todayLabel.charAt(0).toUpperCase() + todayLabel.slice(1);
  $('tts-engine').value = state.tts.mode;
  $('tts-endpoint').value = state.tts.endpoint; $('tts-model').value = state.tts.model; $('tts-external-voice').value = state.tts.externalVoice;
  $('tts-piper-voice').value = state.tts.voice; $('tts-speed').value = String(state.tts.speed);
  $('tts-speed-value').textContent = `${state.tts.speed.toLocaleString('ru-RU')}×`;
  updateTtsEngineVisibility(); updatePiperModelStatus();
  refreshStats(); setDailyCard(new Date().getDate()); renderDictionary(); currentCard = null; loadNextCard();
})();
