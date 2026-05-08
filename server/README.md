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
- **`POST /upload.php`:** Endpoint principale per l'ingestione di file video. Richiede autenticazione (`Authorization: Bearer <token>`).

  **Campi della richiesta (`multipart/form-data`):**
  | Campo | Tipo | Obbligatorio | Descrizione |
  |---|---|---|---|
  | `film` | file | sì | Blob del chunk (o file intero) |
  | `filename` | string | sì | Nome file finale (es. `il_padrino.mp4`) |
  | `chunk_index` | int | no | Indice 0-based del chunk corrente |
  | `total_chunks` | int | no | Numero totale di chunk |
  | `chunk_size` | int | no | Dimensione nominale del chunk (informativo) |
  | `serie_name` | string | no | Nome della serie: instrada l'episodio nella cartella della serie |

  **Formati accettati:** `mp4`, `mkv`, `avi`, `mov`, `webm` — dimensione massima assemblata **10 GB**.

  **Struttura delle cartelle su disco:**
  - Film: `uploads/films/{nome_film}/{nome_film.mp4}`
  - Serie: `uploads/films/{nome_serie}/{nome_episodio}/{episodio.mp4}`

  **Comportamento:**
  - **Upload singolo** (senza `chunk_index`/`total_chunks`): salva il file e avvia subito la transcodifica HLS → risponde `202 Accepted`.
  - **Upload chunked**: ogni chunk intermedio viene salvato in una cartella temporanea (`uploads/tmp/`) e risponde `200 OK`. All'arrivo dell'ultimo chunk, i frammenti vengono riassemblati nel file finale e la transcodifica HLS viene avviata in background → risponde `202 Accepted`.
  - **Idempotente**: un chunk già ricevuto viene riconosciuto e non sovrascritto; il server risponde comunque con successo.
  - **Validazione MIME**: eseguita solo sul primo chunk (o sull'intero file in upload singolo).

  **Risposta `202` (dati restituiti):**
  ```json
  {
    "filename": "il_padrino.mp4",
    "original_name": "Il Padrino.mp4",
    "film_dir": "il_padrino",
    "is_serie": false,
    "serie_name": null,
    "path": "uploads/films/il_padrino/il_padrino.mp4",
    "hls_filename": "il_padrino.m3u8",
    "hls_path": "uploads/films/il_padrino/il_padrino.m3u8",
    "hls_status": "processing",
    "size_bytes": 1234567890,
    "mime_type": "video/mp4"
  }
  ```

## Requisiti di Sistema
- **PHP** (7.4+ o 8.x)
- Un server web (es. **Apache** o **Nginx**)
- **FFmpeg** installato e accessibile globalmente (necessario per generare i file HLS).
- Un Database SQL (es. MySQL o PostgreSQL).
