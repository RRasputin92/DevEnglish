# Третьесторонние словарные данные

## OpenRussian

- Источник: Badestrand/russian-dictionary, опубликованные CSV из репозитория OpenRussian.
- Зафиксированный upstream commit: `50e210c4803237779cb562bc1abcea529066031c`.
- SHA-256 исходного архива: `0d9df19555ad13c3fe99ccd0c5b3fce59a8a7dfa55af500baf8eb779141d3a16`.
- Репозиторий: https://github.com/Badestrand/russian-dictionary
- Исходные данные распространяются по Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0). Полный текст лицензии: `CC-BY-SA-4.0.txt`.
- Для DevEnglish выбранная часть данных была преобразована из русских заголовочных статей и английских глосс в карточки English → Russian; выборка и производные таблицы словаря также распространяются на условиях CC BY-SA 4.0.

## CMU Pronouncing Dictionary

- Источник: cmusphinx/cmudict, файл `cmudict.dict`.
- Зафиксированный upstream commit: `74790861f652b15e4ac49015a90074ad62a27690`.
- SHA-256 исходного архива: `42889766614f5d9961b3185e38dc2407bc9802c6d9c454dfd4336e496a102445`.
- Репозиторий: https://github.com/cmusphinx/cmudict
- Произношения преобразованы из ARPAbet в IPA. Лицензия CMUdict: `CMUdict-LICENSE.txt`.

## Piper TTS

- Движок: `@jtsage/piper-tts-web` (MIT), WebAssembly phonemizer `@diffusionstudio/piper-wasm` (MIT) и ONNX Runtime Web (MIT); версии закреплены в `package-lock.json`.
- Голосовые модели загружаются только по выбору пользователя из `diffusionstudio/piper-voices` на Hugging Face. Каждая модель и её модельная карточка сохраняют собственные лицензионные условия; проверяй их перед распространением или коммерческим использованием.
- Модели хранятся в каталоге пользовательских данных DevEnglish и могут быть удалены из настроек. Тексты для локальной генерации не отправляются в сеть.

## DevEnglish

- Дополнительная подборка английских IT-терминов, разговорных и разработческих фраз составлена для DevEnglish.
- Код приложения распространяется по лицензии Apache 2.0 (корневой файл `LICENSE`).
