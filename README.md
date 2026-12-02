# AI HUB FOTBAL — branch AI-Hub

Aplicație Android reconstruită de la zero pe ramura separată `AI-Hub`. Nu reutilizează ecranele, generatorul sau logica aplicației RobotFotbal.

## Date și actualizare
- Fără chei API de fotbal și fără abonament la feed-uri.
- Programul și rezultatele sunt preluate din fișiere CSV publice Open Matchday (sursa este atribuită în aplicație).
- GitHub Actions actualizează snapshot-ul zilnic și îl publică în `data/football-data.json`.
- Aplicația preia snapshot-ul la deschidere și la apăsarea Actualizează.
- Datele lipsă rămân null/goale; nu se inventează cote, statistici sau meciuri.

## Limite importante
- Sursa CSV nu oferă cote, accidentări, xG sau toate piețele.
- FootballStats publică cote 1X2 și statistici pentru competițiile acoperite; Footiqo publică statistici și cote de deschidere pentru anumite piețe. Aceste surse sunt afișate în aplicație pentru verificare.
- Nu este promisă colectarea tuturor cotelor și piețelor fără API. Site-urile pot schimba structura, restricționa automatizarea sau impune termeni de utilizare.
- Învățarea începe prin păstrarea predicțiilor și rezultatelor confirmate; recalibrarea statistică validă se adaugă după acumularea unui eșantion suficient. Nu există perfecțiune sau câștig garantat.

## Build
Workflow: `.github/workflows/android-apk.yml`
Artifact: `AI-HUB-FOTBAL-APK`

## Daily data
Workflow: `.github/workflows/daily-data.yml`
