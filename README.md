# 🏠 Domácí práce

Rozvrh domácích prací pro rodinu. Mobilní webová aplikace (PWA), kterou si jde přidat na plochu jako apku.

- **Frontend** (`web/`): obyčejné statické soubory. Stačí jakýkoli hosting, bez PHP a bez databáze.
- **Backend** (`apps-script/Code.gs`): Google Apps Script připojený ke Google Tabulce. Tabulka je databáze, skript je API. Zdarma.
- **Ochrana**: celá aplikace je za **heslem domácnosti** (zadává se jednou na zařízení), rodiče mají navíc **PIN**.

```
web/            ← nahrát na hosting
apps-script/    ← zkopírovat do Apps Scriptu u Google Tabulky
tools/          ← lokální testovací server a testy (na hosting nepatří)
```

---

## Nasazení krok za krokem

### 1. Google Tabulka

1. Otevři <https://sheets.new> a tabulku pojmenuj, třeba „Domácí práce – data“.
2. V menu zvol **Rozšíření → Apps Script**.
3. V editoru smaž obsah souboru `Kód.gs` / `Code.gs` a vlož celý obsah souboru `apps-script/Code.gs`. Ulož (💾 nebo Ctrl+S).
4. Vlevo otevři **⚙️ Nastavení projektu** a nastav **Časové pásmo** na `(GMT+01:00) Prague`.

### 2. Příprava dat

1. Vrať se do tabulky a obnov stránku (F5). Za chvíli se v menu objeví **🏠 Domácí práce**.
2. Zvol **🏠 Domácí práce → 1) Připravit tabulku**.
   - Google se zeptá na oprávnění. Klikni na *Pokračovat*, vyber svůj účet, pak *Rozšířené → Přejít na … (nebezpečné)* a *Povolit*. Varování se zobrazí proto, že skript není ověřený Googlem. Je to ale tvůj vlastní skript.
   - Vzniknou listy *Členové, Činnosti, Přidělení, Záznamy, Zařízení, Nastavení* s ukázkovými daty.
3. Jména, zvířátka a barvy profilů pak nastavíš přímo v aplikaci (*Nastavení → Členové domácnosti*), stejně jako přidávání dalších členů a PINy. V tabulce to jde taky, jen v listu **Členové** neměň sloupce `id` a `pin_hash`.
4. Zvol **🏠 Domácí práce → 2) Nastavit heslo domácnosti** (aspoň 6 znaků).
5. Zvol **🏠 Domácí práce → 3) Nastavit PIN rodiče**, jednou pro každého rodiče (4–8 číslic).

### 3. Zveřejnění API

1. V editoru Apps Scriptu klikni na **Nasadit → Nové nasazení**.
2. U „Vyberte typ“ (⚙️) zvol **Webová aplikace**.
3. Nastav **Spustit jako: Já** a **Kdo má přístup: Kdokoli**.
   > „Kdokoli“ je nutné, aby se appka dostala k API. Bez hesla domácnosti ale nikdo žádná data nedostane.
4. Klikni na **Nasadit** a zkopíruj **URL webové aplikace** (končí na `/exec`).

### 4. Web

1. Otevři `web/js/config.js` a vlož URL do `API_URL`:
   ```js
   window.APP_CONFIG = {
     API_URL: 'https://script.google.com/macros/s/AKfy…/exec',
   };
   ```
2. Nahraj **obsah složky `web/`** na hosting (FTP), třeba do složky `/prace/`.
3. Hosting musí běžet na **HTTPS**. Bez něj nejde aplikace přidat na plochu a nefunguje offline.

### 5. Na mobilu

- **iPhone / iPad**: otevři adresu v **Safari**, pak *Sdílet* (□↑) → **Přidat na plochu**.
- **Android**: otevři adresu v **Chrome**, pak menu ⋮ → **Přidat na plochu** / **Nainstalovat aplikaci**.

Při prvním spuštění zadej heslo domácnosti a pojmenuj zařízení („Mobil Anička“, „Tablet obývák“).

---

## Aktualizace

- **Web**: přepiš soubory na hostingu. Změny se projeví při dalším otevření appky.
- **Code.gs**: vlož nový kód, ulož a pak **Nasadit → Spravovat nasazení → ✏️ (upravit) → Verze: Nová verze → Nasadit**. URL zůstane stejná.
  ⚠️ Pokud uděláš „Nové nasazení“, vznikne nová URL a musíš ji přepsat v `config.js`.
- Po aktualizaci skriptu spusť v tabulce znovu **1) Připravit tabulku**. Doplní případné nové sloupce, data nemaže.

## Fotky profilů

Aplikace fotku přímo v mobilu zmenší na čtvereček 160 × 160 px (pár kB) a uloží ji do Google Tabulky do sloupce `foto` v listu Členové. Nepotřebuje tedy žádné další úložiště ani oprávnění. Fotky vidí jen přihlášená zařízení.

## Zabezpečení – jak to funguje

| Vrstva | Kdo | Co chrání |
|---|---|---|
| Heslo domácnosti | celá rodina, jednou na zařízení | přístup k jakýmkoli datům |
| Výběr profilu | děti, bez hesla | jen „kdo jsem“ |
| PIN rodiče | rodiče | schvalování, plánování, správa zařízení |

- Heslo i PINy jsou uložené jen jako hash (Script Properties / list Členové).
- Po přihlášení dostane zařízení náhodný token. Na serveru se ukládá jen jeho hash.
- Po 8 špatných heslech se přihlašování na 15 minut zablokuje. Po 5 špatných PINech z jednoho zařízení se PIN zablokuje na 10 minut.
- Zařízení odhlásíš v aplikaci (*Nastavení → Přihlášená zařízení*) nebo v tabulce (menu → *Odhlásit všechna zařízení*). Ruční přepsání sloupce `aktivni` v listu Zařízení se projeví až do 10 minut.
- Rodičovský režim se zamkne po 15 minutách nečinnosti.
- Soubory v `web/` jsou veřejně stáhnutelné, ale neobsahují žádná data ani hesla. Kdo by chtěl zamknout i je, najde postup v `web/.htaccess.example`. Na iPhonu to ale může zlobit u aplikace přidané na plochu.

## Ruční úpravy v tabulce

Všechno jde dělat v aplikaci. V nouzi se dají data upravit i přímo v tabulce:

- **Činnosti**: `nazev`, `emoji`, `body`, `popis`, `aktivni` (`ano`/`ne`), `poradi`. Nové `id` může být libovolný unikátní text, např. `c-vysavani`.
- **Přidělení**: `tyden` (pondělí, `2026-12-14`), `clen_id`, `cinnost_id`, `dny` (prázdné = celý týden, jinak `1,3,5`).
- **Záznamy**: `datum`, `clen_id`, `cinnost_id`, `typ` = `zaznam` | `trest`, `body`, `stav` = `ceka` | `schvaleno` | `zamitnuto`.
- **Členové**: `role` = `dite` | `rodic`, `aktivni` = `ano` | `ne`. Pohodlněji je upravíš v aplikaci.

## Lokální vyzkoušení (bez Googlu)

Potřebuješ jen [Node.js](https://nodejs.org) 18+.

```bash
node tools/dev-server.mjs     # → http://localhost:8080  (heslo: heslo123, PIN: 1234)
node tools/test-api.mjs       # automatické testy backendu
```

Dev server spouští stejný `Code.gs` nad napodobenou tabulkou v `tools/.dev-data-v1.json`. Smazáním souboru začneš znovu.

## Jak se aplikace používá

### Princip
- Každé dítě má na týden **na starosti** jednu nebo víc **činností** (např. Nádobí), buď na celý týden, nebo jen na vybrané dny.
- Když dítě činnost udělá, ťukne **✓ Hotovo**. Může to udělat kolikrát chce a záznamy se sčítají.
- Rodič záznam **schválí** a body se připíšou, nebo dá **Nesplněno**. Nesplněno jen zruší žádost, nic se neodečte.
- Děti můžou zapsat i **jakoukoli jinou činnost** ze seznamu a dostanou za ni body taky.
- **Trestný bod** dává rodič ručně v Týdnu (tlačítko ⚠️ u dítěte). Kolik bodů se odečte, nastavíš v Nastavení.
- **Nový týden**: přidělené činnosti se samy **posunou dokola**. Co mělo jedno dítě, dostane další.
- Všechny činnosti mají výchozí **1 bod**, rodič může u každé počet změnit.

### Úvodní obrazovka = dashboard
U každého dítěte je vidět, co má tento týden na starosti, a jeho body: **získané**, **trestné** a **bilance**. Ťuknutím se vybere profil.

### Děti
- **Moje činnosti tento týden** s velkým tlačítkem ✓ Hotovo.
- **Udělal(a) jsem i něco jiného**: zápis libovolné další činnosti.
- **Moje záznamy**: co čeká na schválení (jde vzít zpět), co bylo schváleno, nesplněno a trestné body.
- **Jak si stojíme**: dashboard sourozenců.
- Ťuknutím na svůj obrázek si dítě změní jméno, zvířátko nebo fotku. Tlačítkem **👥 Přepnout** se vrátí na úvod.

### Rodiče (PIN), dolní menu
- **✅ Schválit**: *Schválit* / *Nesplněno* / *Schválit vše*.
- **📅 Týden**: u každého dítěte body a činnosti na starosti (*＋ Činnost*, ťuknutím úprava dnů, ✕ odebrání) a tlačítko *⚠️ Trestný bod*. Šipkami přepínáš týdny. Příští týden se připraví sám posunem dokola a tlačítkem *↻* ho jde posunout znovu.
- **🧹 Činnosti**: seznam činností (název, obrázek, body, popis).
- **⚙️ Nastavení**: členové (jméno, fotka/zvířátko, barva, PIN), počet trestných bodů, přihlášená zařízení.

## Plán

- [x] **Fáze 0–1**: backend, PWA, přihlášení, profily, PIN, zařízení
- [x] **Fáze 2–3**: odškrtávání dětmi, schvalování a vracení rodiči
- [x] **v1.0**: model činností (přidělení na týden, záznamy „Hotovo“, schvalování, trestné body, rotace), dashboard
- [x] **Fáze 5**: správa členů a prací v aplikaci
- [ ] **Fáze 6**: podrobnější statistiky (po činnostech, měsíce)
- [ ] **Fáze 7**: offline fronta změn, animace, tmavý režim
