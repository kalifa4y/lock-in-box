<p align="center">
  <img src="docs/preview.png" alt="Lock-in Box" width="100%">
</p>

# Lock-in Box

Regarde moins. Refais. Apprends.

Une longue vidéo YouTube ou un PDF → un cours en français, découpé jour par jour : leçon simple, captures commentées, extraits, reproduction guidée, quiz, tuteur.

## Démarrage

1. Lance **FreeLLMAPI** et/ou **OmniRoute** sur ta machine (la passerelle failover `:4000` les combine déjà).
2. Double-clique `start.bat`.
3. Ouvre <http://127.0.0.1:8765>, colle ton lien, choisis ton objectif en jours.

## IA intégrée

Intégrés directement, dans cet ordre par défaut :

- **Passerelle OmniRoute ↔ FreeLLMAPI** — `http://127.0.0.1:4000/v1`, modèle `auto`
- **OmniRoute** — `http://127.0.0.1:20128/v1` (clé lue depuis `OMNIROUTE_API_KEY`)
- **FreeLLMAPI** — `http://127.0.0.1:31415/v1` (clé lue depuis `FREELLMAPI_API_KEY`)
- **BYOK** — ton endpoint + ta clé, si tu veux autre chose

Chaque tâche (leçons, plan, tuteur, images) peut utiliser un fournisseur différent. Les modèles Whisper se détectent et se téléchargent depuis la page Réglages. Tout reste sur ta machine, sauf le fournisseur que tu branches toi-même.

## Développement

```powershell
py -3.14 -m pip install -r requirements.txt
py -3.14 -m uvicorn app.main:app --app-dir backend --host 127.0.0.1 --port 8765

cd frontend
npm install
npm run dev   # http://127.0.0.1:5173
```

## V1 → V2

V1 : YouTube + PDF texte, transcription vérifiée, leçons guidées, tuteur, planning en jours, Pomodoro.  
V2 : OCR des scans, preuve visuelle optionnelle, publication publique.
