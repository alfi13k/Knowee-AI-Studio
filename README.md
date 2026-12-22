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

## Etap 2 · Generator pomysłów

Na gałęzi feature/idea-generator zatrzymaj poprzednie Studio i uruchom `pnpm start`. Migracja 20261222000100_proposals dodaje historię serii, propozycje oraz decyzje. CMS powinien działać na dotychczasowej gałęzi integracyjnej. Serwer odświeża katalog przy tworzeniu serii oraz przed akceptacją. Wymaga wtedy dostępu do CMS.

W Tematach wybierz kategorię i kliknij **Generuj pomysły**. Bez klucza wybierz **Wklej listę** i przetestuj np.

```text
Dlaczego tygrysy mają paski? | Jak wzór pomaga podczas polowania w wysokiej trawie.
Czy można rozpoznać tygrysa po pręgach? | Identyfikacja osobników na zdjęciach z fotopułapek.
```

Wklej maksymalnie 20 wierszy. Sprawdź propozycje, zmień zakres, wybierz „Zapisz i porównaj”, a następnie zaakceptuj lub odrzuć pojedynczą pozycję. Odrzucone pozycje można ponownie rozpatrzyć w historii. Tylko akceptacja tworzy pomysł w Studio. Po zamknięciu generatora znajdziesz go w odpowiedniej kategorii w zakładce Pomysły.

### Opcjonalne generowanie z OpenAI

1. W katalogu Studio otwórz istniejący plik poleceniem `notepad .env`. Dodaj w nowym wierszu `OPENAI_API_KEY=tu_wstaw_klucz`. Zachowaj pozostałe zmienne. Nie wpisuj klucza w panelu, w wiadomości, w pliku publicznym ani w kodzie.
2. Uruchom Studio ponownie. Wybierz kategorię, liczbę od 1 do 20 i opcjonalne wskazówki. Formularz pokaże model i rezerwację.
3. Po potwierdzeniu wysyłki i kliknięciu „Uruchom generowanie” serwer wyśle do OpenAI ścieżkę kategorii, wskazówki oraz wybrane tytuły i fragmenty zakresów do 240 znaków. Dane mogą obejmować szkice, archiwum i odrzucone pozycje z różnych kategorii. Nie umieszczaj w nich danych poufnych. Używamy Responses API, store=false. Klucz CMS i identyfikatory rekordów pozostają lokalne.
4. Odświeżanie i ponowne otwieranie panelu nie zamawia kolejnej serii. Anulowanie rozpoczętego zadania może pozostawić opłatę. W razie nieznanego wyniku sprawdź użycie po stronie dostawcy przed ręczną próbą.

Jedna seria to najwyżej jedno wywołanie, bez automatycznych dogrywek. Kolejka w PostgreSQL przechowuje rezerwację, stan wykonania, model i wersję instrukcji. Po restarcie niewysłane zadania wznawiają się. Przerwane zadanie po wygaśnięciu dwuminutowej dzierżawy otrzymuje stan UNKNOWN. Usunięcie klucza i restart wyłączają zlecanie nowych wywołań.

Domyślna rezerwacja to 0,03 USD na serię i 0,30 USD na dobę UTC w Studio. Kwoty w bazie to milionowe części USD. Szacunek dla GPT-4.1 mini przyjmuje 0,40 USD za milion tokenów wejścia i 1,60 USD za milion tokenów wyjścia, bez rabatu za pamięć podręczną. Po wyniku Studio zastępuje rezerwację oszacowaniem z raportu tokenów. To lokalna kontrola zleceń, ostateczne opłaty sprawdzaj u dostawcy. Dokumentacja modelu [GPT-4.1 mini](https://developers.openai.com/api/docs/models/gpt-4.1-mini).

### Zakres porównania

Studio porównuje słownictwo z całym pobranym katalogiem i historią. Tożsamy tytuł i zakres istniejącego tematu lub odrzuconej propozycji blokują akceptację. Przy zbieżnych propozycjach oczekujących można wybrać jedną z uzasadnieniem. Po zapisie kolejne identyczne pozycje zostają zablokowane. Ocenę znaczenia wykonuje model w trakcie generowania w ograniczonym kontekście, z pierwszeństwem wybranej kategorii. Panel pokazuje wielkość porównanej próbki. Korekta uruchamia lokalną kontrolę i zachowuje ostrzeżenia AI z generowania. Parafrazy mogą nie zostać wykryte. Wersja pilotażowa nie ma jeszcze indeksu wektorowego.

### Testy etapu 2

W opisanym wyżej izolowanym środowisku testowym ustaw STUDIO_E2E=test, MOCK_STUDIO=1, OPENAI_API_KEY=fake-key i uruchom zbudowany backend z katalogu głównego przez `node -r ./tests/mock-openai.cjs apps/api/dist/main.js` z bazą knowee_ai_studio_test. Uruchom frontend, testowy CMS i `pnpm test`. Atrapa zastępuje wyłącznie żądanie do OpenAI, weryfikuje format i symuluje także timeout.

## Etap 3 · Warsztat artykułu

Aktualizacja z etapu 2 wymaga tylko przełączenia Studio na feature/article-workshop i wykonania `pnpm start`. Migracja 20261222000200_workshop tworzy tabelę ArticleVersion i rozszerza kolejkę IdeaBatch. Nie ma zmian w bazie CMS. Nie trzeba ponownie parować aplikacji.

### Pierwszy artykuł

1. W Tematach kliknij tytuł pomysłu. „Edytuj pomysł” zmienia dane tematu. Kliknięcie tytułu w zakładce istniejących tematów CMS nadal otwiera CMS.
2. W „Źródła i zakres” wprowadź publikację ręcznie lub wyszukaj jej metadane. Do [Crossref](https://www.crossref.org/documentation/retrieve-metadata/rest-api/) trafia wpisana fraza po kliknięciu „Szukaj w Crossref”. Spróbuj angielskich słów kluczowych. Jeśli usługa jest niedostępna, nadal działa formularz ręczny.
3. Otwórz publikację samodzielnie. Wpisz tytuł, adres, rzeczywistą datę dostępu, potwierdzony fakt i miejsce w publikacji. Dodaj ograniczenia, jednostki i zastrzeżenia. Sprawdzenie potwierdź dopiero po odczytaniu oryginału. DOI i wynik wyszukiwania same nie potwierdzają faktu. Studio nie pobiera treści stron z podanych adresów.
4. Przygotuj konspekt w „Plan” i treść w „Artykuł”. Możesz pisać bez AI. Generator korzysta z osobnych poleceń dla planu i tekstu. Udostępniane są tytuł tematu, zakres, plan, instrukcja i notatki ze sprawdzonych publikacji, w tym ich tytuły, twierdzenia, miejsca i ograniczenia. Każde zlecenie ma osobne potwierdzenie i korzysta ze wspólnego budżetu z etapu 2. Nie umieszczaj danych poufnych w wysyłanych polach.
5. Przyjęcie propozycji zapisuje nową wersję. Wygenerowanie tekstu nie zatwierdza jego prawdziwości. W zakładce Artykuł sprawdź każdy blok, zaznacz powiązane źródła i potwierdź zgodność. Zmiana tekstu, rodzaju bloku lub przypisanego źródła w edytorze cofa tę kontrolę. Podgląd „Dowody” pokazuje powiązania. Podgląd telefonu pokazuje opis kadru 4:3 w miejscu przyszłego zdjęcia.
6. W „Kontrola” oddzielono wymagania od zaleceń. Przed zatwierdzeniem wymagamy tytułu, zajawki, treści oraz sprawdzonych dowodów przy blokach poza nagłówkami. Brak minimalnej liczby słów. Reguła Studio 1 liczy słowa w akapitach, listach, ramkach i cytatach przy prędkości 200 słów na minutę. Wynik może różnić się od licznika CMS.
7. Autozapis działa po 1,8 s bezczynności. Przed wyjściem sprawdź komunikat o zapisie. W „Historia” kliknij wybraną wersję, porównaj ją z bieżącą i przywróć jako nowy szkic. W przypadku konfliktu dwóch okien skopiuj poprawki przed odświeżeniem. Zlecenie AI pamięta numer wersji i rewizję tematu. Starszy wynik można czytać i kopiować bez automatycznego zastąpienia nowszego tekstu.

### Model i ograniczenia

Każdy temat ma jedną historię pełnych, walidowanych migawek JSON. Ostatni numer wersji określa bieżący artykuł. Źródła i bloki mają trwałe UUID w ramach szkicu. Jedna karta źródła zawiera jedną notatkę dowodową. Dla kolejnego twierdzenia z innego miejsca tej samej publikacji dodaj kolejną kartę. W tabelach i wykresach separator kolumn to znak |. Dla wykresu w każdym wierszu wpisz etykietę i nieujemną liczbę. Tabele muszą być prostokątne.

Przegląd wersji i zatwierdzenie pozostają w Studio. Przesłanie do CMS oraz publikacja nie są częścią tego etapu. Dane trafiają do bazy Studio, więc wykonuj jej osobne kopie.

### Testy

Uruchom według procedury etapu 2 na osobnych bazach. Test warsztatu działa również bez klucza i zmiennej MOCK_STUDIO, wtedy wpisuje źródło i tekst ręcznie. Atrapa z testów symuluje wyszukiwanie Crossref oraz odpowiedzi OpenAI i pozwala sprawdzić przepływ bez kosztów.
