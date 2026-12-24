<p align="center">
  <img src="docs/preview.png" alt="Lock-in Box — transformer une longue vidéo YouTube en cours guidé" width="100%">
</p>

# Lock-in Box

**Regarde moins. Refais. Apprends.**

Tu as une formation YouTube de 12 h (ou 50 h) jamais terminée, un cours en anglais trop long à suivre, un PDF indigeste ? Colle le lien dans Lock-in Box : l’application le transforme en **cours en français, découpé en sessions quotidiennes**, avec captures de l’écran commentées, extraits vidéo, reproduction guidée pas à pas, quiz de validation et tuteur intégré — jusqu’à ce que tu aies réellement construit ce que la vidéo enseignait.

## Comment ça marche

1. **Tu donnes ta source et ton objectif** — lien YouTube ou PDF texte, et « je veux finir en 30 jours ».
2. **Lock-in Box traite en arrière-plan, par parties d’environ 90 min** (alignées sur les chapitres YouTube) : sous-titres récupérés puis **vérifiés par Whisper** (stratégie adaptative : intégrale sur les courtes durées, échantillons + segments divergents sur les longues), extraction des images clés et des clips des moments importants, génération des leçons.
3. **Chaque jour, ta session est prête** : leçon ré écrite simplement en français (termes techniques gardés en anglais, glossaire inclus), capture de l’écran au moment clé avec description, puis **reproduction guidée** — tu refais l’action dans ton outil, tu coches « C’est fait », on avance. Quiz de validation ; en cas d’échec répété, une mini-leçon de remédiation plus simple est générée.
4. **Un tuteur dans chaque leçon** : « explique autrement », « un autre exemple », questions sur la leçon, le transcript et les images. Pomodoro intégré pour des sessions focus sans s’épuiser.

## 100 % local, jamais verrouillé

- Par défaut, tout tourne sur ta machine : transcription locale, LLM via ton llama.cpp, données en SQLite local.
- Tu peux brancher **ta passerelle locale** (OmniRoute/FreeLLMAPI) ou **ton propre fournisseur avec ta clé API** (BYOK, tout endpoint compatible OpenAI), et choisir quel modèle fait quoi (structuration, synthèse, tuteur, vision).
- Si un modèle Whisper manque, l’app le détecte et te propose de le **télécharger depuis l’interface** — pas de terminal à ouvrir.
- Tes clés restent dans la base locale (dossier `data/`, jamais committé).

## Démarrage (Windows, sur ton PC)

Prérequis : Python 3.14 (`py -3.14`), Node.js, ffmpeg, et un serveur LLM local (llama.cpp) pour le mode par défaut.

```bat
start.bat
```

`start.bat` installe les dépendances Python au premier lancement, compile le frontend si besoin, puis ouvre l’application sur <http://127.0.0.1:8765>.

Pour développer :

```powershell
# Backend seul (depuis la racine du repo)
py -3.14 -m pip install -r requirements.txt
py -3.14 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765

# Frontend seul (proxy vers le backend, http://127.0.0.1:5173)
cd frontend
npm install
npm run dev
```

Réglages conseillés dans l’app (page *Réglages*) : fournisseur `Local (llama.cpp)` sur `http://127.0.0.1:8090/v1`, structuration par un modèle rapide type Qwen 9B, synthèse et vision par un gros modèle type Gemma 4.

## Cas test de référence

La formation « Apprendre Unreal Engine 5 de A à Z » (11 h 58, 157 chapitres, sous-titres automatiques YouTube) : transformation partie par partie, reconstruction guidée du mini-jeu de la formation (levels, Blueprints, ennemis, animations, projectiles, UI barre de vie/score), validation déclarative « C’est fait » à chaque étape. Objectif : terminer le jeu avec ses mains, pas seulement l’avoir regardé.

## Roadmap

- **V1 (ici)** : YouTube + PDF texte, transcription vérifiée, leçons + reproduction guidée + quiz, tuteur par leçon, planning par objectif en jours, Pomodoro, fournisseurs BYOK/passerelle, gestion des modèles in-app.
- **V2** : OCR des PDF scannés, preuves visuelles optionnelles (capture du travail de l’apprenant), publication publique multi-utilisateur, adaptation du niveau par matière.
