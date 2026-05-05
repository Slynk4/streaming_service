# Backend Server API

Questa directory contiene il motore del nostro servizio di streaming: un'API RESTful scritta in **PHP** nativo. Il backend gestisce in modo sicuro le richieste provenienti dal client web, interfacciandosi con un database e gestendo l'elaborazione dei file multimediali.

## Funzionalità Principali

- **Autenticazione Sicura:** Sistema di login e registrazione basato su token. I token hanno una scadenza (rolling expiry) e gestiscono in modo sicuro le sessioni degli utenti, limitando l'accesso alle rotte protette.
- **Upload Video a Blocchi (Chunked):** I file video moderni (fino a 10 GB) non possono essere caricati in una singola richiesta HTTP. L'API supporta il caricamento a chunk: riceve frammenti del file, li salva temporaneamente in una directory e li riassembla automaticamente solo quando il caricamento è completo.
- **Transcodifica HLS (HTTP Live Streaming):** Una volta caricato e riassemblato un file MP4, MKV o AVI, il backend invoca automaticamente **FFmpeg** in background. Il video viene convertito in un formato di streaming adattivo (`.m3u8` e `.ts`), garantendo un playback veloce e senza interruzioni sul frontend.
- **Gestione Catalogo:** Endpoint per l'aggiunta, la modifica, la cancellazione e la visualizzazione di film e serie TV dal database (CRUD completo).
- **Sincronizzazione File:** Meccanismi per sincronizzare automaticamente i file multimediali presenti nel file system con i record del database.

## Panoramica degli Endpoint API

Tutte le risposte sono formattate in JSON strutturato (`success`, `message`, `data`, `errors`).

### Autenticazione (`login.php`)
- `POST /login.php/register`: Registra un nuovo utente fornendo email e password.
- `POST /login.php/login`: Autentica l'utente e restituisce un *Access Token*.
- `GET /login.php/session`: Verifica se la sessione corrente (basata sul token) è ancora valida.
- `POST /login.php/logout`: Invalida il token attuale, scollegando l'utente.
- `GET /login.php/profile`: Restituisce i dati del profilo dell'utente autenticato.
- `DELETE /login.php/account`: Elimina definitivamente l'account dell'utente connesso.

*(Nota: Le rotte protette richiedono l'header HTTP `Authorization: Bearer <token>`).*

### Gestione Catalogo (`film.php`)
- `GET /film.php`: Restituisce l'elenco completo di tutti i film e le serie TV disponibili.
- `GET /film.php/{id}`: Restituisce i dettagli (titolo, descrizione, percorso file, ecc.) di uno specifico media.
- `POST /film.php`: Aggiunge manualmente una nuova voce al catalogo del database.
- `PUT /film.php/{id}`: Aggiorna i metadati di un media esistente.
- `DELETE /film.php/{id}`: Rimuove un media dal database.
- `POST /film.php/sync`: Scansiona la cartella degli upload e sincronizza i nuovi file video non ancora registrati nel database.

### Upload Video (`upload.php`)
- **`POST /upload.php`:** È il cuore del sistema di ingestione video.
  - Supporta metadati per identificare l'indice del chunk corrente (`chunk_index`), il totale dei chunk (`total_chunks`), e la destinazione (`filename`, `serie_name`).
  - È progettato per essere idempotente: gestisce correttamente i ri-tentativi di invio dei chunk senza corrompere i dati.
  - Al completamento dell'ultimo blocco, risponde con un codice `202 Accepted` e inizia la conversione HLS in background.

## Requisiti di Sistema
- **PHP** (7.4+ o 8.x)
- Un server web (es. **Apache** o **Nginx**)
- **FFmpeg** installato e accessibile globalmente (necessario per generare i file HLS).
- Un Database SQL (es. MySQL o PostgreSQL).
