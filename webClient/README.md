# Frontend Web Client

Questa directory ospita l'applicazione web lato client per la nostra Piattaforma di Streaming. È una **Single-Page Application (SPA)** moderna, veloce e reattiva.

## Panoramica

L'obiettivo principale del frontend è fornire un'esperienza utente (UX) eccellente. Dal momento del login fino alla riproduzione in streaming, l'interfaccia è progettata per essere intuitiva e visivamente accattivante, ispirandosi ai migliori servizi di streaming sul mercato.

### Tecnologie Chiave
- **[React](https://reactjs.org/) & [TypeScript](https://www.typescriptlang.org/):** Costruiscono un'architettura a componenti robusta, scalabile e fortemente tipizzata. TypeScript ci aiuta a prevenire bug in fase di compilazione e offre un'autocompletamento eccezionale nell'IDE.
- **[Vite](https://vitejs.dev/):** Utilizzato come build tool e server di sviluppo. Sostituisce i vecchi bundler (come Webpack) offrendo un avvio del server istantaneo e un Hot Module Replacement (HMR) fulmineo.
- **[Tailwind CSS](https://tailwindcss.com/):** Un framework CSS utility-first che ci permette di costruire design complessi e completamente responsive direttamente all'interno dei componenti React, mantenendo uno stile coerente e un'interfaccia pulita su qualsiasi dispositivo (mobile, tablet, desktop).

## Struttura dell'Applicazione

La logica principale e le schermate (views) si trovano sotto la directory `src/pages/`:

- **`main.tsx` & `app.tsx`:** Rappresentano il punto d'ingresso principale dell'app. Qui vengono configurati il routing globale, i provider di stato e il layout base.
- **`login.tsx` & `register.tsx`:** Componenti dedicati ai flussi di autenticazione. Comunicano in modo sicuro con le API backend per ottenere i token di sessione.
- **`filmApp.tsx`:** La dashboard centrale. Mostra agli utenti loggati l'intero catalogo di film e serie TV con layout a griglia.
- **`application/streaming_page.tsx`:** Il player video personalizzato. Si integra con i flussi `.m3u8` generati dal server per fornire lo streaming adattivo (HLS).
- **`application/upload-modal/`:** Contiene i componenti UI avanzati per il caricamento dei file. Include barre di progresso, selezione di film/serie TV e logica di frammentazione (chunking) del video prima di inviarlo all'API.

## Setup e Avvio Locale

Per contribuire allo sviluppo o testare l'interfaccia in locale, segui questi passaggi:

1. **Requisiti Prerequisiti:** Assicurati di avere [Node.js](https://nodejs.org/) installato (versione 16 o superiore consigliata).
2. **Installazione:** Apri il terminale in questa directory (`webClient`) ed esegui:
   ```bash
   npm install
   ```
   Questo scaricherà tutte le dipendenze dichiarate nel `package.json`.
3. **Avvio Server di Sviluppo:** Avvia l'ambiente di sviluppo locale eseguendo:
   ```bash
   npm run dev
   ```
   Il terminale ti mostrerà un URL (solitamente `http://localhost:5173`) dove potrai visualizzare l'app nel tuo browser.
4. **Nota sul Backend:** Per poter testare il login, recuperare i film e fare l'upload dei video, assicurati che il server PHP backend sia attivo e raggiungibile dal client. Se necessario, configura l'URL dell'API nei file `.env` o nei file di configurazione di Vite.
