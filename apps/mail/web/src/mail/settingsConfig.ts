// Copyright (c) 2026 Danaco Official | Danaco Holding Group Sp. z o.o. All rights reserved.
// Use is subject to license terms: see the LICENSE file or https://www.danaco-group.pl
// https://github.com/DanacoOfficial | support@danaco-group.pl
// Katalog ustawień Danaco Mail — sterowany danymi. Zawiera wyłącznie ustawienia, które
// aplikacja WWW faktycznie stosuje (każdy klucz ma odbiorcę w kodzie MailApp / Compose / ReadingPane / util).
export type Field =
  | { t: 'toggle'; k: string; label: string; desc?: string; def?: boolean }
  | { t: 'select'; k: string; label: string; desc?: string; opts: [string, string][]; def?: string }
  | { t: 'text'; k: string; label: string; desc?: string; def?: string; ph?: string }
  | { t: 'number'; k: string; label: string; desc?: string; def?: number; min?: number; max?: number }
  | { t: 'color'; k: string; label: string; def?: string }
  | { t: 'info'; label: string; val: string }
  | { t: 'head'; label: string }
export type Sub = { id: string; label: string; custom?: string; fields?: Field[] }
export type Section = { id: string; icon: string; label: string; subs: Sub[] }

export const SECTIONS: Section[] = [
  { id: 'konta', icon: 'ic-users', label: 'Konta', subs: [
    { id: 'twoje', label: 'Twoje konta', custom: 'accounts' },
    { id: 'podpisy', label: 'Podpisy', custom: 'signatures' },
    { id: 'kategorie', label: 'Kategorie', custom: 'categories' },
    { id: 'sync', label: 'Synchronizacja', fields: [
      { t: 'select', k: 'sync.interval', label: 'Częstotliwość pobierania poczty', desc: 'Dodatkowo poczta odświeża się po powrocie do karty i po odzyskaniu połączenia.', opts: [['1', 'Co 1 min'], ['5', 'Co 5 min'], ['10', 'Co 10 min'], ['30', 'Co 30 min'], ['manual', 'Ręcznie']], def: '5' },
    ] },
  ] },
  { id: 'ogolne', icon: 'ic-gear', label: 'Ogólne', subs: [
    { id: 'wyglad', label: 'Wygląd', custom: 'appearance' },
    { id: 'jezyk', label: 'Data i godzina', fields: [
      { t: 'select', k: 'gen.firstDay', label: 'Pierwszy dzień tygodnia', desc: 'Kalendarz i panel „Mój dzień”.', opts: [['1', 'Poniedziałek'], ['0', 'Niedziela'], ['6', 'Sobota']], def: '1' },
      { t: 'select', k: 'gen.timeFmt', label: 'Format czasu', opts: [['24', '24-godzinny'], ['12', '12-godzinny (AM/PM)']], def: '24' },
      { t: 'select', k: 'gen.dateFmt', label: 'Format daty', opts: [['dmy', 'DD.MM.RRRR'], ['ymd', 'RRRR-MM-DD'], ['mdy', 'MM/DD/RRRR']], def: 'dmy' },
      { t: 'select', k: 'gen.tz', label: 'Strefa czasowa', desc: 'Godziny wiadomości na liście i w czytaniu.', opts: [['', 'Zgodna z urządzeniem'], ['Europe/Warsaw', '(UTC+01:00) Warszawa'], ['Europe/London', '(UTC+00:00) Londyn'], ['America/New_York', '(UTC-05:00) Nowy Jork']], def: '' },
    ] },
    { id: 'powiad', label: 'Powiadomienia', fields: [
      { t: 'toggle', k: 'notify.mail', label: 'Powiadomienia o nowej poczcie', def: true },
      { t: 'toggle', k: 'notify.desktop', label: 'Powiadomienia systemowe przeglądarki', desc: 'Wymaga zgody przeglądarki — kliknij dzwonek na pasku tytułu.', def: true },
      { t: 'toggle', k: 'notify.preview', label: 'Pokaż podgląd treści w powiadomieniu', def: true },
      { t: 'toggle', k: 'notify.priorityOnly', label: 'Pomijaj wiadomości automatyczne (no-reply, newslettery)', def: false },
      { t: 'toggle', k: 'notify.calendar', label: 'Przypomnienia kalendarza', def: true },
      { t: 'select', k: 'notify.dnd', label: 'Nie przeszkadzać', desc: 'Dotyczy powiadomień i dźwięku nowej poczty.', opts: [['off', 'Wyłączone'], ['work', 'Poza godzinami pracy (8:00–17:00, dni robocze)'], ['always', 'Zawsze (wyciszone)']], def: 'off' },
    ] },
    { id: 'dzwieki', label: 'Dźwięki', fields: [
      { t: 'toggle', k: 'sound.enabled', label: 'Dźwięki w aplikacji', def: false },
      { t: 'toggle', k: 'sound.newMail', label: 'Dźwięk nowej poczty', def: false },
      { t: 'toggle', k: 'sound.sent', label: 'Dźwięk wysłania wiadomości', def: true },
      { t: 'select', k: 'sound.volume', label: 'Głośność', opts: [['low', 'Cicho'], ['med', 'Średnio'], ['high', 'Głośno']], def: 'med' },
    ] },
    { id: 'ulatwienia', label: 'Ułatwienia dostępu', fields: [
      { t: 'select', k: 'a11y.shortcuts', label: 'Skróty klawiszowe', opts: [['danaco', 'Włączone'], ['off', 'Wyłączone']], def: 'danaco' },
      { t: 'toggle', k: 'a11y.highContrast', label: 'Wysoki kontrast', def: false },
      { t: 'toggle', k: 'a11y.reduceMotion', label: 'Ogranicz animacje', def: false },
      { t: 'select', k: 'a11y.textScale', label: 'Skala interfejsu', opts: [['90', '90%'], ['100', '100%'], ['110', '110%'], ['125', '125%'], ['150', '150%']], def: '100' },
    ] },
    { id: 'prywatnosc', label: 'Prywatność', fields: [
      { t: 'toggle', k: 'priv.remoteImages', label: 'Blokuj zewnętrzne obrazy w wiadomościach (śledzenie)', def: true },
    ] },
    { id: 'wyszuk', label: 'Wyszukiwanie', fields: [
      { t: 'select', k: 'search.scope', label: 'Domyślny zakres', opts: [['mailbox', 'Wszystkie foldery bieżącego konta'], ['folder', 'Bieżący folder'], ['all', 'Wszystkie konta']], def: 'mailbox' },
    ] },
    { id: 'start', label: 'Uruchamianie', fields: [
      { t: 'select', k: 'start.module', label: 'Moduł startowy', opts: [['mail', 'Poczta'], ['pulpit', 'Pulpit'], ['calendar', 'Kalendarz']], def: 'mail' },
    ] },
    { id: 'oapp', label: 'O aplikacji', custom: 'about' },
  ] },
  { id: 'poczta', icon: 'ic-mail', label: 'Poczta', subs: [
    { id: 'uklad', label: 'Układ', fields: [
      { t: 'toggle', k: 'mail.focused', label: 'Skrzynka wyróżniona (Priorytetowe / Inne)', desc: 'Wiadomości automatyczne trafiają do zakładki „Inne”.', def: false },
      { t: 'select', k: 'mail.readingPane', label: 'Panel czytania', desc: 'Na telefonie wiadomość zawsze otwiera się na całym ekranie.', opts: [['right', 'Po prawej'], ['bottom', 'Na dole'], ['off', 'Ukryty (wiadomość na całym ekranie)']], def: 'right' },
      { t: 'select', k: 'mail.density', label: 'Gęstość listy', opts: [['comfortable', 'Komfortowa'], ['cozy', 'Przytulna'], ['compact', 'Kompaktowa']], def: 'comfortable' },
      { t: 'toggle', k: 'mail.conversation', label: 'Domyślnie widok wątków (konwersacje)', desc: 'Przełącznik „Płasko / Wątki” nad listą zmienia to samo ustawienie.', def: false },
      { t: 'toggle', k: 'conv.newestTop', label: 'Najnowsze na górze', def: true },
      { t: 'toggle', k: 'mail.senderImages', label: 'Pokaż awatary nadawców', def: true },
    ] },
    { id: 'redag', label: 'Redagowanie', fields: [
      { t: 'select', k: 'compose.font', label: 'Domyślna czcionka', opts: [['Manrope', 'Manrope'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times New Roman']], def: 'Manrope' },
      { t: 'number', k: 'compose.size', label: 'Domyślny rozmiar', def: 16, min: 8, max: 36 },
      { t: 'toggle', k: 'compose.alwaysCc', label: 'Zawsze pokazuj DW', def: false },
      { t: 'toggle', k: 'compose.alwaysBcc', label: 'Zawsze pokazuj UDW', def: false },
      { t: 'select', k: 'compose.replyStyle', label: 'Klawisz R odpowiada', opts: [['reply', 'Nadawcy'], ['replyAll', 'Wszystkim']], def: 'reply' },
      { t: 'toggle', k: 'compose.quote', label: 'Cytuj oryginalną wiadomość w odpowiedzi', def: true },
      { t: 'select', k: 'compose.sigPosition', label: 'Podpis w odpowiedzi', desc: 'Gdzie wstawić podpis przy odpowiedzi i przekazywaniu', opts: [['above', 'Nad cytowaną wiadomością'], ['below', 'Pod cytowaną wiadomością (na dole)']], def: 'above' },
      { t: 'toggle', k: 'compose.spellcheck', label: 'Sprawdzanie pisowni', def: true },
      { t: 'toggle', k: 'compose.autosave', label: 'Autozapis wersji roboczych (co 30 s po zmianie)', def: true },
      { t: 'number', k: 'compose.undoSend', label: 'Cofanie wysyłania (sekundy, 0 = wyślij od razu)', def: 5, min: 0, max: 30 },
      { t: 'toggle', k: 'compose.attachWarn', label: 'Ostrzegaj o brakującym załączniku', desc: 'Gdy w treści jest mowa o załączniku, a nie dodano pliku.', def: true },
    ] },
    { id: 'zalaczniki', label: 'Załączniki', fields: [
      { t: 'number', k: 'att.maxMb', label: 'Maksymalny łączny rozmiar załączników (MB)', desc: 'Serwer przyjmuje wiadomości do ok. 18 MB załączników.', def: 18, min: 1, max: 18 },
    ] },
    { id: 'reguly', label: 'Reguły i filtry', custom: 'rules' },
    { id: 'filtry', label: 'Filtry (serwer)', custom: 'filters' },
    { id: 'auto', label: 'Odpowiedź automatyczna', custom: 'vacation' },
    { id: 'przekaz', label: 'Przekazywanie', custom: 'forward' },
    { id: 'potw', label: 'Potwierdzenia', fields: [
      { t: 'toggle', k: 'track.readReceipt', label: 'Domyślnie żądaj potwierdzenia przeczytania', def: false },
    ] },
    { id: 'ksiazka', label: 'Adresaci', fields: [
      { t: 'toggle', k: 'addr.autoComplete', label: 'Podpowiadaj adresy podczas pisania', def: true },
      { t: 'toggle', k: 'addr.autoAdd', label: 'Zapamiętuj adresy odbiorców wysłanych wiadomości', def: true },
    ] },
  ] },
  { id: 'bezp', icon: 'ic-shield', label: 'Bezpieczeństwo', subs: [
    { id: 'login', label: 'Logowanie', custom: 'security' },
    { id: 'sesje', label: 'Sesja', fields: [
      { t: 'toggle', k: 'sec.autologout', label: 'Wyloguj po bezczynności', def: false },
      { t: 'select', k: 'sec.idleMin', label: 'Czas bezczynności', opts: [['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '60 min']], def: '15' },
    ] },
  ] },
  { id: 'centrum', icon: 'ic-grid', label: 'Moduły', subs: [
    { id: 'moduly', label: 'Widoczność modułów', fields: [
      { t: 'head', label: 'Moduły widoczne w menu' },
      { t: 'toggle', k: 'mod.mail', label: 'Poczta', def: true },
      { t: 'toggle', k: 'mod.calendar', label: 'Kalendarz', def: true },
      { t: 'toggle', k: 'mod.contacts', label: 'Kontakty', def: true },
      { t: 'toggle', k: 'mod.tasks', label: 'Zadania', def: true },
      { t: 'toggle', k: 'mod.pulpit', label: 'Pulpit', def: true },
      { t: 'toggle', k: 'mod.addons', label: 'Dodatki', def: true },
    ] },
  ] },
  { id: 'magazyn', icon: 'ic-archive', label: 'Kopia ustawień', subs: [
    { id: 'importeksport', label: 'Eksport i import', custom: 'impexp' },
  ] },
]
