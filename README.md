# FOOTBALL AI PRO

Aplicație Android exclusiv pentru analiză de fotbal, cote, probabilități estimate și bilete demonstrative.

## Funcții

- Catalog și meciuri din competițiile europene acceptate de filtrul aplicației.
- Cote și piețe reale furnizate de TheRundown API v2.
- Actualizare manuală online a cotelor și scorurilor pentru până la 30 de meciuri din ultimele 3 ore și următoarele 72 de ore.
- Piețe: rezultat, șansă dublă, goluri, intervale de goluri, ambele marchează, reprize, cornere și cartonașe, în măsura în care furnizorul le returnează.
- Patru bilete generate automat, cotă totală țintă minimum 40, cote individuale 1.10–1.50, maximum 30 selecții și maximum două apariții ale aceluiași meci în biletele generate.
- Două bilete manuale și Biletul Robot 3, construit din selecțiile adăugate de utilizator.
- Căutare manuală a meciului după echipe și data aleasă.
- Salvare locală, istoric și verificarea rezultatelor din datele disponibile.

## Configurare API

Cheia TheRundown API v2 se introduce în Setări și este păstrată local pe telefon. Nu o publica în repository sau în mesaje. Accesul la ligi, piețe, case de pariuri și actualizări depinde de planul API.

## Limitele datelor

- Cotele și piețele afișate sunt numai cele returnate efectiv de furnizor.
- Probabilitatea derivată din cotă nu este o predicție garantată. Probabilitățile fără marjă sunt calculate numai când toate rezultatele aceleiași piețe sunt disponibile pentru aceeași linie și casă.
- Popularitatea reală a pariurilor (procente de bilete/bani) nu este furnizată de TheRundown pentru toate meciurile. Aplicația nu inventează aceste procente; linkul extern de popularitate este separat de analiza cotelor.
- Actualizarea cotelor se face la cerere, pentru a controla consumul API și a evita limitele 429. Nu rulează permanent în fundal.
- Aplicația nu plasează pariuri și nu garantează rezultate.

## APK

GitHub Actions → **Build ROBOT FOTBAL APK** → Artifacts.
