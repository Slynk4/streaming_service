# 🎬 Piattaforma di Streaming Web 
# [SEP](https://stream.slynk.org/)

Benvenuti nella **Piattaforma di Streaming Web**! Questo progetto è un'applicazione full-stack completa progettata per la gestione e lo streaming di film e serie TV. Offre un'esperienza utente fluida e moderna, permettendo agli utenti di registrarsi, sfogliare un catalogo multimediale, caricare nuovi contenuti video (anche di grandi dimensioni tramite upload a blocchi o "chunked") e riprodurre i contenuti tramite streaming adattivo HLS (HTTP Live Streaming).

## Architettura del Progetto

Il progetto è diviso in due componenti principali, sviluppati per garantire modularità, scalabilità e performance:

- **[Backend API Server](./server/README.md):** Un'API REST solida e performante scritta in PHP. Gestisce la logica di business, l'autenticazione sicura tramite token, le operazioni sul database (CRUD per film e serie TV) e un avanzato sistema di elaborazione video in background con FFmpeg per generare i flussi HLS.
- **[Frontend Web Client](./webClient/README.md):** Una Single-Page Application (SPA) reattiva e dal design accattivante, sviluppata con **React**, **TypeScript**, **Vite** e **Tailwind CSS**. Offre interfacce per il login, il player video, e una dashboard per gestire il caricamento di nuovi media.

## Come Iniziare

Per avviare l'intero progetto nel tuo ambiente di sviluppo, ti invitiamo a leggere le documentazioni specifiche per ciascun modulo. Lì troverai istruzioni dettagliate sui requisiti, l'installazione delle dipendenze e l'avvio dei server:

1. [Istruzioni Backend (Server)](./server/README.md)
2. [Istruzioni Frontend (Client Web)](./webClient/README.md)

---
*Progettato per offrire un'esperienza di streaming premium, dal caricamento del file alla visione.*
