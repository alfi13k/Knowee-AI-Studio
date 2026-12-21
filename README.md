# Knowee AI Studio

Etap 1 · lokalny warsztat do planowania polskich tematów. Studio ma własną bazę PostgreSQL. Pobiera wyłącznie katalog CMS. Zapis, edycja i archiwizacja pomysłów nigdy nie zapisują treści w CMS. Generowanie AI i import szkiców będą osobnymi etapami.

## Pierwsze uruchomienie na Windows

Wymagane Node 24, pnpm 11.25, Git, Docker Desktop z kontenerami Linux i skonfigurowany Knowee Content Manager z integracją AI Studio. Umieść oba repozytoria obok siebie. Zatrzymaj poprzedni proces CMS przez Ctrl+C. Zachowaj istniejący plik .env CMS.

W katalogu Knowee-AI-Studio uruchom kolejno

```powershell
pnpm install --frozen-lockfile
pnpm pair
```

Skrypt tworzy lokalny .env Studio z losowym hasłem bazy i uzupełnia AI_STUDIO_READ_KEY w obu plikach .env. Zachowuje zgodne klucze i odmawia nadpisania rozbieżnych. Przy innym położeniu CMS użyj np. `pnpm pair "D:\Projekty\Knowee-Content-Manager"`. Nie udostępniaj plików .env. W przypadku zmiany instalacji ustaw unikalny KNOWEE_INSTANCE_ID w CMS przed pierwszą synchronizacją. Domyślna nazwa instalacji to knowee-local.

Uruchom w dwóch oknach PowerShell po jednym `pnpm start`, najpierw w CMS i po jego starcie w Studio. Kolejne uruchomienia wymagają tylko tych dwóch poleceń. Skrypt Studio uruchamia kontener db, stosuje migracje i uruchamia aplikację.

Otwórz [Tematy](http://127.0.0.1:3100/topics). Wybierz kategorię, dodaj pomysł z zakresem, odśwież stronę. Po wyłączeniu CMS kliknij Synchronizuj. Nadal można korzystać z ostatniego katalogu. Po ponownym uruchomieniu CMS odśwież katalog.

## Architektura i ograniczenia

- Next.js na 3100 przekazuje /api/v1 do NestJS na 3101. PostgreSQL Studio działa na 5434 z własnym wolumenem. Dostęp wyłącznie lokalny, bez kont zespołu. Nie wystawiaj portów publicznie.
- Nest pobiera capabilities, catalog i strony topics z 3001 na starcie, co 15 minut i na żądanie. Otwarta karta pobiera stan przy wejściu i ręcznym odświeżeniu. Wadliwa migawka nie nadpisuje poprzedniej. W pilotażu kompletna sprawdzona migawka mieści się w jednym rekordzie JSONB. Zmiana źródła wymaga osobnego przeglądu.
- StudioTopic i AuditEvent przechowują pomysł oraz jego kolejne wersje w jednej transakcji. Zniknięcie kategorii zachowuje ostatnią ścieżkę. Wybierz nową kategorię przed zapisem. Porównanie całego tytułu i zakresu obejmuje archiwum. Podobieństwo semantyczne jest poza etapem 1.
- Nie wymaga klucza dostawcy AI. Aby wyłączyć odczyt, usuń AI_STUDIO_READ_KEY z CMS i zrestartuj jego API. Zapisana kopia katalogu pozostanie w Studio.

## Weryfikacja

`pnpm build`, `pnpm typecheck`, `pnpm test`. Drugi test wymaga działających obu aplikacji na izolowanych bazach testowych, zmiennej STUDIO_E2E=test, klucza AI_STUDIO_READ_KEY w środowisku testowym i Chromium dla Playwright. Tworzy testową kategorię CMS oraz pomysły Studio. Nie włączaj go na bazach roboczych.
