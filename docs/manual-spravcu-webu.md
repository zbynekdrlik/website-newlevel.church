# Ako spravovať web New Level Church

Príručka pre služobníka · Práca s Codexom alebo Claude · 19. decembra 2026

## 1. Mapa webu a vstupy pre tím

Kliknutím na názov otvoríš stránku. Pri odovzdaní si ulož najmä tri odkazy podľa toho, komu slúžiš: **prihlášku Youth** pre účastníkov, **Správy** pre odosielateľa pozvánok a **Rozpis riadu** pre koordinátora.

### Verejný web · čo môžeš zdieľať

- [Domov · newlevel.church](https://www.newlevel.church/)
  - **Návšteva zboru** → [O nás](https://www.newlevel.church/about/), [Kontakt, bohoslužby a mapa](https://www.newlevel.church/contact/), [Galéria](https://www.newlevel.church/gallery/) a [Dar](https://www.newlevel.church/dar/).
  - **Mládež** → [Youth](https://www.newlevel.church/youth/) → [priamo na prihlášku alebo odhlásenie](https://www.newlevel.church/youth/#registracia). Starý [odkaz Party](https://www.newlevel.church/party/) vedie na Youth.
  - **Podujatia** → [Najbližšie akcie](https://www.newlevel.church/#akcie) → stránky konkrétnych termínov: [Chlapský večer](https://www.newlevel.church/akcie/chlapsky-vecer/#prihlaska), [Krsty na Youth](https://www.newlevel.church/akcie/krsty-na-youth/#prihlaska), [Silvestrovský večer](https://www.newlevel.church/akcie/silvestrovsky-vecer/#prihlaska). Pred zdieľaním over dátum a otvorenie registrácie.
  - **Vyučovanie** → [Kurzy](https://www.newlevel.church/kurzy/) → jednotlivé lekcie, napríklad [prvá lekcia](https://www.newlevel.church/kurzy/lekcia-1/).

### Tím · panely a osobné odkazy

- **Pozvánky na Youth a akcie** → [Správy · /admin/sms](https://www.newlevel.church/admin/sms). Kľúč pre rozosielanie odomkne výber kontaktov, skupiny, plánovanie a históriu.
- **Koordinátor riadu** → [Rozpis riadu · /staff/riad](https://www.newlevel.church/staff/riad). Vlastný kľúč pre službu sprístupní ľudí, dostupnosť, obsadenie a odoslanie rozpisu.
  - **Člen tímu** → [Môj rozpis · /riad](https://www.newlevel.church/riad). V praxi otvára svoj osobný odkaz zo správy na Discorde. Samotná základná adresa jeho službu neotvorí.
- **Obsah webu** → pracuj v Codexe alebo Claude s [repozitárom webu](https://github.com/zbynekdrlik/website-newlevel.church). Na webe existuje aj [redakčný panel · /admin/](https://www.newlevel.church/admin/). Pri správe cez AI ho nepotrebuješ.
- **Bufet** → [pokladňa a sklad](https://bufet.newlevel.church). Ide o samostatnú aplikáciu. Obsluha potrebuje účet s oprávnením pre danú službu.

Nový počítač (2) · Úpravy cez AI (3) · Pozvánky na Youth (4) · Riady (5) · Riešenie problémov (6) · Externé služby (7) · Technické podklady (8).

## 2. GitHub a prvé spustenie

**Origin** je názov, pod ktorým si Git pamätá vzdialený projekt. Pre tento web je to **https://github.com/zbynekdrlik/website-newlevel.church.git**. Zmeny odoslané do hlavnej vetvy **main** spúšťajú zverejnenie. [Otvoriť origin na GitHube](https://github.com/zbynekdrlik/website-newlevel.church)

### Prvýkrát na novom počítači

1. Potrebuješ Git, Node.js s npm a vlastný prístup do GitHub projektu. Automatické zostavenie webu používa Node.js 20. Otvor Terminál v priečinku, kde chceš mať projekt. Dostupnosť nástrojov over týmito príkazmi.

```sh
git --version
node --version
npm --version
```

2. Stiahni pracovnú kópiu, vojdi do jej priečinka, nainštaluj závislosti a spusti náhľad. Každý riadok je samostatný príkaz. Kopírovanie projektu cez git clone robíš iba pri prvom nastavení.

```sh
git clone https://github.com/zbynekdrlik/website-newlevel.church.git
cd website-newlevel.church
npm ci
npm run dev
```

3. Otvor adresu, ktorú vypíše terminál, zvyčajne **http://localhost:4321**. Tento náhľad beží na tvojom počítači. Ten istý priečinok otvor aj v Codexe alebo Claude. Náhľad ukončíš klávesmi **Ctrl+C**.

### Nabudúce a pred zverejnením

V priečinku projektu si príkazom **git status -sb** over vetvu a rozpracované súbory. **git remote get-url origin** vypíše adresu zdrojového projektu. Ak máš čistú hlavnú vetvu, príkaz **git pull --ff-only** stiahne novšie zmeny. Pri rozpracovanej úprave otvor jej pôvodnú vetvu a požiadaj AI, aby skontrolovala stav pred pokračovaním.

```sh
npm run build
npm run preview
```

Prvý príkaz vytvorí hotové stránky v priečinku dist. Druhý ich otvorí v lokálnom náhľade. Na čítanie stránok a úpravu obsahu nepotrebuješ servisné kľúče. Niektoré panely však volajú živé služby aj z náhľadu. Test správy alebo prihlášky si dohodni s príjemcom. Stav zverejnenia vidíš v [GitHub Actions](https://github.com/zbynekdrlik/website-newlevel.church/actions/workflows/deploy.yml).

## 3. Ako upravujem web

Presne si naplánujem, čo chcem na webe zmeniť. Otvorím projekt v Codexe alebo Claude a vlastnými slovami zadám, ako má vyzerať výsledok. O zvyšok sa postará AI.

## 4. Pozvánky na Youth a správy na Discorde

### Utorok · e-mail

1. V [SMS admine](https://www.newlevel.church/admin/sms) nastavím dátum Youth. V časti **Napíš správu** zvolím iba **Email** a v zozname príjemcov kliknem na **Vybrať všetkých**.
2. Vyplním predmet a text pozvánky. Napríklad „Ahoj, {{name}}! Pozývame ťa na Youth {{event_date}}.“ Za **{{name}}** sa doplní meno príjemcu a za **{{event_date}}** termín vybraného stretnutia.
3. Do poľa **Testovací email** zadám svoju adresu a kliknem na **Poslať testovací email**. V doručenej správe skontrolujem oslovenie, termín a odkaz na prihlášku. Až potom kliknem na **Odoslať emaily teraz**.

### Streda alebo štvrtok večer · WhatsApp pre neprihlásených

1. Otvorím [šablónu youth_invitation v Meta](https://business.facebook.com/latest/whatsapp_manager/message_templates/?business_id=121731029995037&tab=message-templates&childRoute=CAPI&psp_linking_success=false&id=2529290087571368&nav_ref=whatsapp_manager&asset_id=2503059076852768) a kliknem na **Edit template**. Do **Body** napíšem pozvánku. Oslovenie nechám presne **Ahoj, {{1}}! 👋**. Pri odoslaní sa za **{{1}}** doplní krstné meno príjemcu.
2. V **Call to Action** nastavím tlačidlo s odkazom na prihlášku. Na bežný Youth použijem [prihlášku Youth](https://www.newlevel.church/youth/#registracia). Pri pozvánke na krsty som do **Website URL** vložil [https://www.newlevel.church/akcie/krsty-na-youth/#prihlaska](https://www.newlevel.church/akcie/krsty-na-youth/#prihlaska).
3. Kliknem na **Submit for review**. Podľa mojej skúsenosti schválenie často trvá asi päť minút. Pokračujem, keď Meta ukáže stav **Active**.
4. V SMS admine v časti **Napíš správu** zvolím iba **WhatsApp**, spôsob **Schválená Meta šablóna (kampane)**, názov **youth_invitation** a jazyk **sk**. V poli **Fotografia kampane** vyberiem obrázok. Text správy už berie WhatsApp zo schválenej šablóny.
5. Najprv kliknem na **Zrušiť výber**, označím iba svoj kontakt a odošlem pozvánku sebe. Na telefóne skontrolujem meno, text, fotku a kam vedie tlačidlo.
6. Keď test sedí, skontrolujem dátum Youth a v **Komu poslať** vyberiem **Nie sú prihlásení na tento dátum**. Obnovím zoznam, kliknem na **Vybrať všetkých**, skontrolujem počet a odošlem pozvánku tejto skupine.

**Discord.** Keď účastník odošle prihlášku, organizátorom automaticky príde upozornenie do vlákna **PARTY registracia**. Ak chcem pozvať ľudí aj priamo v Discorde, vložím do dohodnutého kanála krátky text a verejný odkaz na Youth.

## 5. Služba riadu a Discord

### Koordinátor pripraví mesiac

1. Otvor [rozpis pre tím](https://www.newlevel.church/staff/riad), prihlás sa kľúčom pre túto službu a vyber mesiac. V **Ľudia** skontroluj aktívnych členov a v **Dostupnosť** dni, keď nemôžu prísť.
2. Zvoľ **Vytvoriť / doplniť rozpis**. Systém obsadzuje štvrtky a nedele podľa dostupnosti a doterajšieho počtu služieb. Skontroluj mená pri dátumoch. Pri človeku, ktorý v ten deň slúži aj v bufete, skontroluj jeho označenie v **Ľudia**.
3. **Poslať na Discord** použi, keď chceš rozpis zverejniť tímu. Služobník potvrdí alebo odmietne termín cez svoj osobný odkaz. Po odmietnutí systém hľadá náhradu. Ak nik voľný nie je, skontroluj obsadenie daného dňa.


### Kedy Discord napíše

**Prvý deň mesiaca o 09:00 slovenského času** systém doplní voľné služby a odošle mesačný rozpis do nastaveného vlákna. **Deň pred službou o 09:00** pošle pripomienku na nasledujúci deň. Pri štvrtkovej službe ju teda hľadaj v stredu a pri nedeľnej v sobotu. Člena môže označiť, ak má v rozpise vyplnené svoje Discord ID. [Pravidlá odosielania](../supabase/functions/dishwasher-roster/index.ts)

### Člen potvrdí službu alebo požiada o náhradu

Otvor svoju správu na [Discorde](https://discord.com/app) a klikni na osobný odkaz pri svojom mene. V **Môj rozpis** vyber **Môžem prísť** alebo **Nemôžem prísť**. Ak si už potvrdil a situácia sa zmenila, vyber **Predsa nemôžem**. Odkaz umožňuje reagovať v tvojom mene, preto ho neposielaj náhradníkovi. [Osobný rozpis](../src/pages/riad.astro)

Pri odmietnutí systém zaznačí nedostupnosť, pokúsi sa obsadiť termín ďalším dostupným človekom a aktualizuje príslušné správy vo vlákne. Koordinátor skontroluje výsledok v rozpise. Ak miesto zostalo voľné, dohodne náhradu a priradí ju k dátumu. Potvrdenie znamená prísľub účasti. O skutočnom vykonaní služby sa tím dohodne osobne.

**Ak správa chýba**, koordinátor otvorí **Rozpis riadu → Ľudia** a overí pripojené vlákno. Tlačidlo **Poslať testovaciu správu** zverejní skutočný test. Pri režime s botom vyžadujú tlačidlá v Discorde zhodné ID používateľa. Prístup do súkromných vlákien Youth aj riadu odovzdá správca Discordu členovi tímu.

## 6. Keď niečo nefunguje

**AI hlási hotovú zmenu, ale na webe vidím pôvodnú verziu.** Over, či pozeráš verejnú adresu alebo miestny náhľad. Potom použi tento pokyn.

> Na [verejná adresa] stále vidím „[pôvodný text]“. Skontroluj, či sa oprava dostala do main na GitHube a či pre túto zmenu úspešne dobehol postup Deploy to Cloudflare Pages. Zisti, čo presne vidí návštevník a v ktorom kroku vznikol problém.

**Na verejný web sa dostala chyba.** Ak poznáš správny údaj, zadaj presnú opravu. Ak treba obnoviť pôvodný stav, môžeš napísať: „Vráť iba poslednú úpravu [čoho]. Ukáž mi obnovenú stránku v náhľade a skontroluj, že novšie nesúvisiace úpravy zostali zachované.“ Potom daj pokyn na zverejnenie.

**Prihláška nepribudla na Discorde.** Zisti názov akcie, termín a čo sa účastníkovi zobrazilo po odoslaní. Technik najprv overí záznam v Supabase a potom stav upozornenia. Ak sa prihláška uložila, oneskorený Discord sa dá riešiť samostatne. Účastníka tak nemusíš žiadať o ďalšie odoslanie.

**Správa zo stránky Kontakt neprišla.** Tento formulár posiela správu cez Web3Forms do nastavenej schránky. So správcom schránky skontroluj priečinok nevyžiadanej pošty a cieľovú adresu vo Web3Forms. Zmena verejnej adresy v päte webu sama nezmení príjemcu formulára.

**Pozvánka neprišla.** Skontroluj históriu, vybraného príjemcu, kanál a termín odoslania. Pri jednej chýbajúcej správe neposielaj celú kampaň znova. Ak mešká viac naplánovaných kampaní, technik najprv preverí čakajúce správy. Po obnovení automatického odosielania sa môžu ihneď odoslať aj staré pozvánky.

### Čo odovzdať nástupcovi osobne

- **Ľudia.** Zapíšte si meno a súkromný kontakt na človeka, ktorý potvrdzuje oznamy, na správcu schránky z kontaktného formulára a na technika, ktorému sa dá zavolať pred podujatím.
- **Prístupy.** Ukážte si projekt v Codexe alebo Claude a overte, že nástupca má vlastný prístup do GitHubu. Podľa náplne služby mu cez správcu hesiel odovzdajte aj prístup ku kampaniam a rozpisu. Pre technika určte vlastníkov GitHubu, Cloudflare, Supabase a domény vrátane obnovy účtov a predĺženia domény. Heslá, záložné kódy ani tajné kľúče nepíšte do manuálu.
- **Skúška odovzdania.** Nech nový služobník sám publikuje jednu dohodnutú opravu a ukáže výsledok na mobile. Spolu otvorte aj najbližšiu akciu. Pri hlásení poruchy stačia adresa stránky, čas, očakávaný výsledok a skutočný výsledok. Na snímke zakryte osobné údaje.

## 7. Ktorá služba má čo na starosti

Pri bežnej úprave otvoríš projekt v AI a skontroluješ web. Do účtov nižšie vstupuješ, keď potrebuješ zistiť, kde sa zastavilo zverejnenie, doručenie alebo prihlásenie. Pri odovzdaní si ku každému používanému účtu zaznač jeho vlastníka a spôsob obnovy prístupu.

### Kód, doména a údaje

- **GitHub** uchováva kód aj históriu úprav. V Actions otvor beh zodpovedajúci tvojej zmene. [Repozitár](https://github.com/zbynekdrlik/website-newlevel.church) · [Nasadenia](https://github.com/zbynekdrlik/website-newlevel.church/actions/workflows/deploy.yml)
- **Cloudflare** zverejňuje web a vybavuje požiadavky formulárov smerujúce na server. V účte nájdi projekt Pages **newlevel-church**. V zóne **newlevel.church** sú nastavenia DNS, ktoré smerujú doménu a overujú odosielanie e-mailov. Kto obnovuje vlastníctvo domény, si potvrď pri odovzdaní. [Cloudflare](https://dash.cloudflare.com/)
- **Supabase** uchováva prihlášky, front odchádzajúcich správ a služby riadu. Serverové funkcie vykonávajú zápisy, posielajú správy a obsluhujú pravidelné úlohy. Technik tu nájde aj záznamy chýb. [Projekt Supabase](https://supabase.com/dashboard/project/kbpuhcuiljbwgxgiauku)

### Komunikácia s účastníkmi a tímom

- **Resend** odosiela e-mailové pozvánky. Ak e-mail chýba, pozri stav v paneli Správy, potom doručenie u poskytovateľa. [Resend](https://resend.com/login)
- **Infobip** odosiela SMS z aktuálneho panela Správy. Pri chybe si poznač čas a identifikátor správy z histórie. [Infobip](https://portal.infobip.com/)
- **Meta WhatsApp Business** spravuje číslo, schválené šablóny a stav doručenia správ cez WhatsApp. [Meta Business](https://business.facebook.com/)
- **Discord** prijíma registračné upozornenia a správy o službe riadu do tímových vlákien. Bežný odkaz na vlákno získaj od koordinátora. Tajná adresa na automatické odosielanie správ, nazývaná webhook, zostáva na serveri. [Discord](https://discord.com/app)
- **Web3Forms** doručuje formulár zo stránky Kontakt do nastavenej schránky. Pri výpadku over príjemcu formulára a spam. [Web3Forms](https://web3forms.com/)

### Obsah z iných služieb

Úvodná stránka prehráva videá z [YouTube kanála zboru](https://www.youtube.com/@NEWLEVELCHURCH), Kontakt a Youth zobrazujú vloženú mapu Google a stránky používajú Google Fonts na písmo. Odkazy na sociálne siete nájdeš v [nastaveniach projektu](../src/content/settings/general.json).

## 8. Technické podklady

**Ako sa zmena dostane von.** Codex alebo Claude upraví súbory projektu. Keď sa schválená verzia odošle do hlavnej vetvy main na GitHube, spustí sa automatické zverejnenie. GitHub Actions spustí zostavenie v Astro 5 a odošle hotové stránky do Cloudflare Pages, projekt newlevel-church. Prihlášky, front správ a rozpis žijú v Supabase. Úspešná aktualizácia stránky teda ešte nepotvrdzuje, že funguje zápis do databázy alebo doručenie správy.

- **Pravidlá pre AI.** V [pokynoch projektu](../AGENTS.md) sú súvislosti, ktoré má AI skontrolovať pred zmenou. Podľa nich vie nájsť správnu časť webu aj spôsob overenia.
- **Obsah a médiá.** [Časy bohoslužieb a adresa](../src/content/settings/contact.json) sú spoločné údaje pre viac stránok. Ďalšie texty sú v [obsahu webu](../src/content) a časť priamo v [šablónach stránok](../src/pages). [Fotky na úvode](../src/content/homepage/hero.json) majú výrez pre mobil aj počítač. [Galérie](../src/utils/gallery.ts) používajú samostatné záznamy fotiek.
- **Akcie.** [Katalóg akcií](../src/content/homepage/upcoming-events.json) obsahuje termíny a odkazy. Pre obyčajný oznam vynechaj registrationUrl. Vlastné stránky sú v [priečinku akcií](../src/pages/akcie). Pri formulári zosúlaď identifikátor udalosti, termín uzávierky a typ prihlášky s databázou. Odoslanie vedie cez [Cloudflare](../functions/api/register-event.js) do [funkcie pre registrácie](../supabase/functions/register-site-event/index.ts).
- **Youth a kontaktný formulár.** [Registrácie Youth](../supabase/functions/register-party/index.ts) a [počet prihlásených na jedlo](../functions/api/counter.js) majú vlastné spracovanie. [Formulár Kontakt](../src/pages/contact/index.astro) odosiela údaje priamo službe Web3Forms.
- **Správy a služby.** Pozri [nasadenie správ a poskytovateľov](messaging-deployment.md), [potvrdenia doručenia WhatsApp](whatsapp-delivery-webhook.md) a [nastavenie rozpisu a Discordu](dishwasher-roster.md). Schému Bufetu a pravidlá prístupov popisuje [technická mapa projektu](../AGENTS.md).

### Pri zmene serverových funkcií

Zmeny webu nasadí zápis do main. Pri zmene databázy alebo serverových funkcií skontroluj cieľový Supabase projekt kbpuhcuiljbwgxgiauku, čakajúce migrácie a poradie pre danú funkciu v technickej mape projektu. GitHub workflow tieto zmeny nenasadí. Kľúče poskytovateľov a servisný kľúč Supabase patria na server. Do verejných súborov webu ich nevkladaj.

### Ako odovzdať správu WhatsApp šablón

Nový správca sa prihlási vlastným účtom na Facebooku. Existujúce číslo a šablóna youth_invitation zostávajú v tom istom WhatsApp Business účte.

1. Správca portfólia otvorí [nastavenia Meta Business Suite](https://business.facebook.com/settings/), vyberie portfólio s účtom používaným pre Youth a v **Ľudia → Pozvať ľudí** zadá e-mail nástupcu.
2. Pri výbere firemných účtov mu priradí príslušný **WhatsApp účet** s oprávnením upravovať šablóny a odošle pozvánku.
3. Nástupca prijme pozvánku z e-mailu a pod vlastným prihlásením otvorí **WhatsApp Manager → Message templates → Manage templates → youth_invitation**. Prístup si overí tým, že otvorí **Edit template**. [Návod Meta](https://business-auth.facebook.com/business/learn/lessons/introduction-meta-business-suite)
