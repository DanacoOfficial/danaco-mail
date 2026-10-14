// Pełny katalog ustawień Danaco Mail (centrum operacyjne) — sterowany danymi.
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

const yn: [string, string][] = [['on', 'Włączone'], ['off', 'Wyłączone']]
export const SECTIONS: Section[] = [
  { id: 'konta', icon: 'ic-users', label: 'Konta', subs: [
    { id: 'twoje', label: 'Twoje konta', custom: 'accounts' },
    { id: 'podpisy', label: 'Podpisy', custom: 'signatures' },
    { id: 'kategorie', label: 'Kategorie', custom: 'categories' },
    { id: 'sync', label: 'Synchronizacja', fields: [
      { t: 'select', k: 'sync.interval', label: 'Częstotliwość pobierania', opts: [['1', 'Co 1 min'], ['5', 'Co 5 min'], ['10', 'Co 10 min'], ['30', 'Co 30 min'], ['manual', 'Ręcznie']], def: '5' },
      { t: 'toggle', k: 'sync.push', label: 'Push (natychmiastowe powiadomienia IMAP IDLE)', def: true },
      { t: 'toggle', k: 'sync.onStart', label: 'Synchronizuj przy starcie', def: true },
      { t: 'number', k: 'sync.days', label: 'Pobieraj wiadomości z ostatnich (dni)', def: 90, min: 7, max: 3650 },
    ] },
  ] },
  { id: 'ogolne', icon: 'ic-gear', label: 'Ogólne', subs: [
    { id: 'wyglad', label: 'Wygląd', custom: 'appearance' },
    { id: 'jezyk', label: 'Język i region', fields: [
      { t: 'select', k: 'gen.lang', label: 'Język aplikacji', opts: [['pl', 'polski (Polska)'], ['en', 'English (US)'], ['de', 'Deutsch'], ['cs', 'Čeština']], def: 'pl' },
      { t: 'select', k: 'gen.region', label: 'Region / format', opts: [['pl', 'Polska'], ['us', 'Stany Zjednoczone'], ['gb', 'Wielka Brytania']], def: 'pl' },
      { t: 'select', k: 'gen.firstDay', label: 'Pierwszy dzień tygodnia', opts: [['1', 'Poniedziałek'], ['0', 'Niedziela'], ['6', 'Sobota']], def: '1' },
      { t: 'select', k: 'gen.timeFmt', label: 'Format czasu', opts: [['24', '24-godzinny'], ['12', '12-godzinny (AM/PM)']], def: '24' },
      { t: 'select', k: 'gen.dateFmt', label: 'Format daty', opts: [['dmy', 'DD.MM.RRRR'], ['ymd', 'RRRR-MM-DD'], ['mdy', 'MM/DD/RRRR']], def: 'dmy' },
      { t: 'select', k: 'gen.tz', label: 'Strefa czasowa', opts: [['Europe/Warsaw', '(UTC+01:00) Warszawa'], ['Europe/London', '(UTC+00:00) Londyn'], ['America/New_York', '(UTC-05:00) Nowy Jork']], def: 'Europe/Warsaw' },
    ] },
    { id: 'powiad', label: 'Powiadomienia', fields: [
      { t: 'toggle', k: 'notify.desktop', label: 'Powiadomienia na pulpicie', def: true },
      { t: 'toggle', k: 'notify.preview', label: 'Pokaż podgląd treści w powiadomieniu', def: true },
      { t: 'toggle', k: 'notify.priorityOnly', label: 'Tylko Priorytetowe', def: false },
      { t: 'toggle', k: 'notify.mail', label: 'Nowa poczta', def: true },
      { t: 'toggle', k: 'notify.calendar', label: 'Przypomnienia kalendarza', def: true },
      { t: 'toggle', k: 'notify.tasks', label: 'Terminy zadań', def: true },
      { t: 'toggle', k: 'notify.chat', label: 'Wiadomości z komunikatorów', def: true },
      { t: 'select', k: 'notify.dnd', label: 'Nie przeszkadzać', opts: [['off', 'Wyłączone'], ['work', 'Poza godzinami pracy'], ['always', 'Zawsze (wyciszone)']], def: 'off' },
    ] },
    { id: 'dzwieki', label: 'Dźwięki', fields: [
      { t: 'toggle', k: 'sound.enabled', label: 'Dźwięki w aplikacji', def: false },
      { t: 'toggle', k: 'sound.newMail', label: 'Dźwięk nowej poczty', def: false },
      { t: 'toggle', k: 'sound.sent', label: 'Dźwięk wysłania', def: true },
      { t: 'select', k: 'sound.volume', label: 'Głośność', opts: [['low', 'Cicho'], ['med', 'Średnio'], ['high', 'Głośno']], def: 'med' },
    ] },
    { id: 'ulatwienia', label: 'Ułatwienia dostępu', fields: [
      { t: 'select', k: 'a11y.shortcuts', label: 'Zestaw skrótów klawiszowych', opts: [['danaco', 'Danaco Mail'], ['outlook', 'Outlook'], ['gmail', 'Gmail'], ['off', 'Wyłączone']], def: 'danaco' },
      { t: 'toggle', k: 'a11y.keytips', label: 'Porady klawiszy (Alt)', def: true },
      { t: 'toggle', k: 'a11y.highContrast', label: 'Wysoki kontrast', def: false },
      { t: 'toggle', k: 'a11y.reduceMotion', label: 'Ogranicz animacje', def: false },
      { t: 'select', k: 'a11y.textScale', label: 'Skala tekstu', opts: [['90', '90%'], ['100', '100%'], ['110', '110%'], ['125', '125%'], ['150', '150%']], def: '100' },
      { t: 'toggle', k: 'a11y.cursorAssist', label: 'Pokazuj pozycję kursora', def: false },
    ] },
    { id: 'prywatnosc', label: 'Prywatność i dane', fields: [
      { t: 'toggle', k: 'priv.history', label: 'Historia wyszukiwania i sugestie', def: true },
      { t: 'toggle', k: 'priv.diag', label: 'Wysyłaj diagnostykę i raporty o błędach', def: false },
      { t: 'toggle', k: 'priv.remoteImages', label: 'Blokuj zewnętrzne obrazy (śledzenie)', def: true },
      { t: 'toggle', k: 'priv.readReceiptAsk', label: 'Pytaj o potwierdzenie przeczytania', def: true },
      { t: 'toggle', k: 'priv.telemetry', label: 'Statystyki użycia', def: false },
    ] },
    { id: 'wyszuk', label: 'Wyszukiwanie', fields: [
      { t: 'select', k: 'search.scope', label: 'Domyślny zakres', opts: [['mailbox', 'Bieżąca skrzynka'], ['folder', 'Bieżący folder'], ['all', 'Wszystkie konta']], def: 'mailbox' },
      { t: 'toggle', k: 'search.includeDeleted', label: 'Uwzględnij usunięte', def: true },
      { t: 'toggle', k: 'search.fuzzy', label: 'Dopasowanie przybliżone', def: true },
      { t: 'number', k: 'search.topResults', label: 'Liczba najlepszych wyników', def: 7, min: 3, max: 50 },
    ] },
    { id: 'offline', label: 'Offline', fields: [
      { t: 'toggle', k: 'offline.enabled', label: 'Dostęp offline', def: false },
      { t: 'select', k: 'offline.folders', label: 'Foldery do zapisania', opts: [['default', 'Domyślne i ulubione'], ['all', 'Wszystkie']], def: 'default' },
      { t: 'number', k: 'offline.days', label: 'Dni do zapisania', def: 30, min: 1, max: 365 },
      { t: 'toggle', k: 'offline.attachments', label: 'Dołącz załączniki', def: true },
    ] },
    { id: 'start', label: 'Uruchamianie', fields: [
      { t: 'select', k: 'start.open', label: 'Po otwarciu', opts: [['ask', 'Pytaj o przywrócenie'], ['never', 'Zawsze nowy widok'], ['restore', 'Przywróć ostatni widok']], def: 'restore' },
      { t: 'select', k: 'start.module', label: 'Moduł startowy', opts: [['mail', 'Poczta'], ['pulpit', 'Pulpit'], ['calendar', 'Kalendarz']], def: 'mail' },
      { t: 'toggle', k: 'start.system', label: 'Uruchamiaj przy starcie systemu', def: false },
      { t: 'toggle', k: 'start.minimized', label: 'Startuj zminimalizowany do zasobnika', def: false },
    ] },
    { id: 'zaaw', label: 'Zaawansowane', fields: [
      { t: 'toggle', k: 'adv.hwAccel', label: 'Akceleracja sprzętowa', def: true },
      { t: 'toggle', k: 'adv.devTools', label: 'Tryb developerski', def: false },
      { t: 'number', k: 'adv.cacheMb', label: 'Limit pamięci podręcznej (MB)', def: 512, min: 64, max: 8192 },
    ] },
    { id: 'oapp', label: 'O aplikacji', custom: 'about' },
  ] },
  { id: 'poczta', icon: 'ic-mail', label: 'Poczta', subs: [
    { id: 'uklad', label: 'Układ', fields: [
      { t: 'toggle', k: 'mail.focused', label: 'Skrzynka wyróżniona (Priorytetowe / Inne)', def: true },
      { t: 'toggle', k: 'mail.preview', label: 'Podgląd treści na liście', def: true },
      { t: 'select', k: 'mail.readingPane', label: 'Panel czytania', opts: [['right', 'Po prawej'], ['bottom', 'Na dole'], ['off', 'Ukryty']], def: 'right' },
      { t: 'select', k: 'mail.density', label: 'Gęstość listy', opts: [['comfortable', 'Komfortowa'], ['cozy', 'Przytulna'], ['compact', 'Kompaktowa']], def: 'comfortable' },
      { t: 'toggle', k: 'mail.conversation', label: 'Widok konwersacji (wątki)', def: true },
      { t: 'toggle', k: 'mail.senderImages', label: 'Pokaż awatary nadawców', def: true },
      { t: 'toggle', k: 'mail.previewText', label: 'Pokaż fragment treści', def: true },
    ] },
    { id: 'redag', label: 'Redagowanie', fields: [
      { t: 'select', k: 'compose.format', label: 'Format wiadomości', opts: [['html', 'HTML'], ['text', 'Zwykły tekst']], def: 'html' },
      { t: 'select', k: 'compose.font', label: 'Domyślna czcionka', opts: [['Manrope', 'Manrope'], ['Arial', 'Arial'], ['Calibri', 'Calibri'], ['Georgia', 'Georgia'], ['Times New Roman', 'Times New Roman']], def: 'Manrope' },
      { t: 'number', k: 'compose.size', label: 'Domyślny rozmiar', def: 16, min: 8, max: 36 },
      { t: 'toggle', k: 'compose.alwaysBcc', label: 'Zawsze pokazuj UDW', def: false },
      { t: 'toggle', k: 'compose.alwaysCc', label: 'Zawsze pokazuj DW', def: false },
      { t: 'select', k: 'compose.replyStyle', label: 'Domyślna odpowiedź', opts: [['reply', 'Odpowiedz'], ['replyAll', 'Odpowiedz wszystkim']], def: 'reply' },
      { t: 'toggle', k: 'compose.quote', label: 'Cytuj oryginalną wiadomość', def: true },
      { t: 'select', k: 'compose.sigPosition', label: 'Podpis w odpowiedzi', desc: 'Gdzie wstawić podpis przy odpowiedzi i przekazywaniu', opts: [['above', 'Nad cytowaną wiadomością'], ['below', 'Pod cytowaną wiadomością (na dole)']], def: 'above' },
      { t: 'toggle', k: 'compose.spellcheck', label: 'Sprawdzanie pisowni', def: true },
      { t: 'toggle', k: 'compose.autosave', label: 'Autozapis wersji roboczych', def: true },
      { t: 'number', k: 'compose.undoSend', label: 'Cofanie wysyłania (sekundy)', def: 5, min: 0, max: 30 },
      { t: 'toggle', k: 'compose.linkPreview', label: 'Podgląd linków', def: true },
      { t: 'toggle', k: 'compose.attachWarn', label: 'Ostrzegaj o brakującym załączniku', def: true },
    ] },
    { id: 'zalaczniki', label: 'Załączniki', fields: [
      { t: 'number', k: 'att.maxMb', label: 'Maksymalny rozmiar (MB)', def: 25, min: 1, max: 200 },
      { t: 'toggle', k: 'att.cloudLarge', label: 'Duże pliki jako link do chmury', def: false },
      { t: 'toggle', k: 'att.scan', label: 'Skanuj antywirusowo (jeśli dostępne)', def: true },
      { t: 'select', k: 'att.savePath', label: 'Domyślny zapis', opts: [['downloads', 'Pobrane'], ['ask', 'Pytaj za każdym razem']], def: 'downloads' },
    ] },
    { id: 'konwersacje', label: 'Konwersacje i czyszczenie', fields: [
      { t: 'toggle', k: 'conv.newestTop', label: 'Najnowsze na górze', def: true },
      { t: 'toggle', k: 'conv.showFromOthers', label: 'Pokaż wiadomości z innych folderów w wątku', def: true },
      { t: 'toggle', k: 'conv.autoArchive', label: 'Automatyczne archiwizowanie', def: false },
      { t: 'number', k: 'conv.autoArchiveDays', label: 'Archiwizuj po (dniach)', def: 90, min: 7, max: 3650 },
    ] },
    { id: 'reguly', label: 'Reguły i filtry', custom: 'rules' },
    { id: 'filtry', label: 'Filtry (serwer)', custom: 'filters' },
    { id: 'spam', label: 'Wiadomości-śmieci i blokowani', fields: [
      { t: 'select', k: 'spam.level', label: 'Poziom ochrony', opts: [['off', 'Wyłączone'], ['low', 'Niski'], ['high', 'Wysoki'], ['safelist', 'Tylko zaufani']], def: 'low' },
      { t: 'toggle', k: 'spam.deletePermanently', label: 'Trwale usuwaj podejrzane', def: false },
      { t: 'toggle', k: 'spam.reportBack', label: 'Zgłaszaj spam do dostawcy', def: true },
    ] },
    { id: 'auto', label: 'Odpowiedzi automatyczne', fields: [
      { t: 'toggle', k: 'vacation.on', label: 'Włącz autoresponder (poza biurem)', def: false },
      { t: 'text', k: 'vacation.subject', label: 'Temat', ph: 'Poza biurem' },
      { t: 'text', k: 'vacation.msg', label: 'Treść', ph: 'Dziękuję za wiadomość…' },
      { t: 'toggle', k: 'vacation.externalOnly', label: 'Tylko do nadawców spoza organizacji', def: false },
    ] },
    { id: 'przekaz', label: 'Przekazywanie', fields: [
      { t: 'toggle', k: 'fwd.on', label: 'Automatyczne przekazywanie', def: false },
      { t: 'text', k: 'fwd.to', label: 'Przekazuj na adres', ph: 'adres@…' },
      { t: 'toggle', k: 'fwd.keepCopy', label: 'Zachowaj kopię', def: true },
    ] },
    { id: 'potw', label: 'Potwierdzenia i śledzenie', fields: [
      { t: 'toggle', k: 'track.readReceipt', label: 'Żądaj potwierdzenia przeczytania', def: false },
      { t: 'toggle', k: 'track.delivery', label: 'Żądaj potwierdzenia dostarczenia', def: false },
    ] },
    { id: 'subskrypcje', label: 'Subskrypcje', custom: 'subs' },
    { id: 'ksiazka', label: 'Książka adresowa / LDAP', fields: [
      { t: 'toggle', k: 'ldap.on', label: 'Katalog LDAP', def: false },
      { t: 'text', k: 'ldap.host', label: 'Serwer LDAP', ph: 'ldap.firma.pl' },
      { t: 'text', k: 'ldap.base', label: 'Baza wyszukiwania (DN)', ph: 'ou=people,dc=firma,dc=pl' },
      { t: 'toggle', k: 'addr.autoComplete', label: 'Autouzupełnianie odbiorców', def: true },
      { t: 'toggle', k: 'addr.autoAdd', label: 'Dodawaj odbiorców do kontaktów', def: true },
    ] },
  ] },
  { id: 'kalendarz', icon: 'ic-cal', label: 'Kalendarz', subs: [
    { id: 'wyswietl', label: 'Wyświetlanie', fields: [
      { t: 'select', k: 'cal.defaultView', label: 'Widok domyślny', opts: [['day', 'Dzień'], ['week', 'Tydzień'], ['workweek', 'Tydzień roboczy'], ['month', 'Miesiąc']], def: 'week' },
      { t: 'select', k: 'cal.scale', label: 'Skala czasu', opts: [['15', '15 min'], ['30', '30 min'], ['60', '60 min']], def: '30' },
      { t: 'toggle', k: 'cal.weekNumbers', label: 'Numery tygodni', def: false },
      { t: 'select', k: 'cal.workStart', label: 'Początek dnia pracy', opts: [['7', '07:00'], ['8', '08:00'], ['9', '09:00']], def: '8' },
      { t: 'select', k: 'cal.workEnd', label: 'Koniec dnia pracy', opts: [['16', '16:00'], ['17', '17:00'], ['18', '18:00']], def: '17' },
      { t: 'toggle', k: 'cal.weekend', label: 'Pokaż weekendy', def: true },
    ] },
    { id: 'zdarz', label: 'Zdarzenia i zaproszenia', fields: [
      { t: 'select', k: 'cal.defaultDuration', label: 'Domyślny czas trwania', opts: [['15', '15 min'], ['30', '30 min'], ['60', '60 min']], def: '30' },
      { t: 'toggle', k: 'cal.shorten', label: 'Skracaj spotkania', def: true },
      { t: 'toggle', k: 'cal.autoAccept', label: 'Automatycznie akceptuj zaproszenia', def: false },
      { t: 'toggle', k: 'cal.addFromMail', label: 'Dodawaj wydarzenia z e-maili', def: true },
    ] },
    { id: 'przypom', label: 'Przypomnienia', fields: [
      { t: 'select', k: 'cal.reminder', label: 'Domyślne przypomnienie', opts: [['0', 'Brak'], ['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '1 godz']], def: '15' },
      { t: 'toggle', k: 'cal.sound', label: 'Dźwięk przypomnienia', def: true },
    ] },
    { id: 'pogoda', label: 'Pogoda', fields: [
      { t: 'toggle', k: 'cal.weather', label: 'Pokaż pogodę', def: true },
      { t: 'select', k: 'cal.weatherUnit', label: 'Jednostka', opts: [['c', '°C'], ['f', '°F']], def: 'c' },
    ] },
  ] },
  { id: 'kontakty', icon: 'ic-users', label: 'Kontakty', subs: [
    { id: 'wyswietl', label: 'Wyświetlanie', fields: [
      { t: 'select', k: 'contacts.sort', label: 'Sortuj według', opts: [['last', 'Nazwiska'], ['first', 'Imienia']], def: 'last' },
      { t: 'select', k: 'contacts.display', label: 'Wyświetlaj jako', opts: [['fl', 'Imię Nazwisko'], ['lf', 'Nazwisko, Imię']], def: 'fl' },
      { t: 'toggle', k: 'contacts.photos', label: 'Pokaż zdjęcia', def: true },
    ] },
    { id: 'dupl', label: 'Duplikaty i scalanie', fields: [
      { t: 'toggle', k: 'contacts.mergeSuggest', label: 'Sugeruj scalanie duplikatów', def: true },
      { t: 'toggle', k: 'contacts.autoMerge', label: 'Scalaj automatycznie identyczne', def: false },
    ] },
  ] },
  { id: 'zadania', icon: 'ic-task', label: 'Zadania', subs: [
    { id: 'ogolne', label: 'Ogólne', fields: [
      { t: 'toggle', k: 'tasks.showCompleted', label: 'Pokaż ukończone', def: false },
      { t: 'select', k: 'tasks.sort', label: 'Sortuj według', opts: [['due', 'Terminu'], ['priority', 'Priorytetu'], ['created', 'Daty utworzenia']], def: 'due' },
      { t: 'toggle', k: 'tasks.reminders', label: 'Przypomnienia o terminach', def: true },
      { t: 'toggle', k: 'tasks.fromFlagged', label: 'Twórz zadania z oflagowanych e-maili', def: true },
    ] },
  ] },
  { id: 'bezp', icon: 'ic-shield', label: 'Bezpieczeństwo', subs: [
    { id: 'login', label: 'Logowanie', custom: 'security' },
    { id: 'sesje', label: 'Sesje i blokada', fields: [
      { t: 'toggle', k: 'sec.autologout', label: 'Wyloguj po bezczynności', def: false },
      { t: 'select', k: 'sec.idleMin', label: 'Czas bezczynności', opts: [['5', '5 min'], ['15', '15 min'], ['30', '30 min'], ['60', '60 min']], def: '15' },
      { t: 'toggle', k: 'sec.lockOnMinimize', label: 'Blokuj po zminimalizowaniu', def: false },
    ] },
    { id: 'szyfr', label: 'Szyfrowanie (S/MIME, PGP)', fields: [
      { t: 'toggle', k: 'sec.smime', label: 'Włącz S/MIME (wymaga certyfikatu)', def: false },
      { t: 'toggle', k: 'sec.signDefault', label: 'Domyślnie podpisuj cyfrowo', def: false },
      { t: 'toggle', k: 'sec.encryptDefault', label: 'Domyślnie szyfruj', def: false },
    ] },
    { id: 'backup', label: 'Kopie zapasowe', fields: [
      { t: 'toggle', k: 'sec.autoBackup', label: 'Automatyczna kopia zapasowa', def: true },
      { t: 'select', k: 'sec.backupFreq', label: 'Częstotliwość', opts: [['daily', 'Codziennie'], ['weekly', 'Co tydzień']], def: 'daily' },
    ] },
  ] },
  { id: 'centrum', icon: 'ic-grid', label: 'Centrum', subs: [
    { id: 'moduly', label: 'Moduły', fields: [
      { t: 'head', label: 'Włącz moduły widoczne na pasku bocznym' },
      { t: 'toggle', k: 'mod.mail', label: 'Poczta', def: true },
      { t: 'toggle', k: 'mod.calendar', label: 'Kalendarz', def: true },
      { t: 'toggle', k: 'mod.contacts', label: 'Kontakty', def: true },
      { t: 'toggle', k: 'mod.tasks', label: 'Zadania', def: true },
      { t: 'toggle', k: 'mod.pulpit', label: 'Pulpit', def: true },
      { t: 'toggle', k: 'mod.chat', label: 'Komunikatory', def: true },
      { t: 'toggle', k: 'mod.entertainment', label: 'Rozrywka', def: false },
      { t: 'toggle', k: 'mod.addons', label: 'Dodatki', def: true },
    ] },
    { id: 'pulpit', label: 'Pulpit (widgety)', fields: [
      { t: 'toggle', k: 'dash.unified', label: 'Wiele kont na jednym pulpicie', def: true },
      { t: 'toggle', k: 'dash.agenda', label: 'Widget: Dziś / agenda', def: true },
      { t: 'toggle', k: 'dash.weather', label: 'Widget: Pogoda', def: true },
      { t: 'toggle', k: 'dash.news', label: 'Widget: Wiadomości / RSS', def: false },
      { t: 'toggle', k: 'dash.clock', label: 'Widget: Zegar światowy', def: false },
      { t: 'toggle', k: 'dash.notes', label: 'Widget: Notatki', def: true },
    ] },
    { id: 'komunik', label: 'Komunikatory', fields: [
      { t: 'toggle', k: 'chat.unread', label: 'Pokaż licznik nieprzeczytanych', def: true },
      { t: 'toggle', k: 'chat.notify', label: 'Powiadomienia z komunikatorów', def: true },
      { t: 'select', k: 'chat.status', label: 'Status', opts: [['available', 'Dostępny'], ['busy', 'Zajęty'], ['away', 'Zaraz wracam'], ['offline', 'Niewidoczny']], def: 'available' },
    ] },
    { id: 'rozrywka', label: 'Rozrywka', fields: [
      { t: 'toggle', k: 'fun.rss', label: 'Czytnik RSS / wiadomości', def: false },
      { t: 'toggle', k: 'fun.music', label: 'Mini-odtwarzacz', def: false },
      { t: 'toggle', k: 'fun.pomodoro', label: 'Pomodoro / timer skupienia', def: true },
    ] },
    { id: 'automatyzacje', label: 'Automatyzacje', fields: [
      { t: 'toggle', k: 'auto.flows', label: 'Włącz automatyzacje (przepływy pracy)', def: false },
      { t: 'toggle', k: 'auto.snooze', label: 'Inteligentne odkładanie wiadomości', def: true },
      { t: 'toggle', k: 'auto.followUp', label: 'Przypominaj o braku odpowiedzi', def: false },
    ] },
  ] },
  { id: 'dodatki', icon: 'ic-ai', label: 'Integracje', subs: [
    { id: 'wtyczki', label: 'Wtyczki', custom: 'plugins' },
    { id: 'ai', label: 'Asystent AI', fields: [
      { t: 'toggle', k: 'ai.enabled', label: 'Włącz asystenta AI', def: true },
      { t: 'toggle', k: 'ai.summaries', label: 'Podsumowania wątków', def: true },
      { t: 'toggle', k: 'ai.replies', label: 'Sugerowane odpowiedzi', def: true },
      { t: 'toggle', k: 'ai.translate', label: 'Tłumaczenie (DeepL)', def: true },
      { t: 'select', k: 'ai.tone', label: 'Domyślny ton odpowiedzi', opts: [['formal', 'Formalny'], ['neutral', 'Neutralny'], ['friendly', 'Przyjazny']], def: 'neutral' },
    ] },
  ] },
  { id: 'magazyn', icon: 'ic-archive', label: 'Magazyn i dane', subs: [
    { id: 'pliki', label: 'Pliki danych', custom: 'about' },
    { id: 'importeksport', label: 'Import / Eksport', custom: 'impexp' },
    { id: 'pamiec', label: 'Pamięć podręczna', fields: [
      { t: 'number', k: 'storage.cacheMb', label: 'Limit pamięci podręcznej (MB)', def: 512, min: 64, max: 8192 },
      { t: 'toggle', k: 'storage.compress', label: 'Kompresuj lokalne kopie', def: true },
    ] },
  ] },
]
