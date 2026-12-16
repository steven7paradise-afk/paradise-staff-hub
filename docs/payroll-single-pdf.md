# Cedolini da PDF unico

In **Cedolini → PDF unico per tutti** si selezionano salone, mese e anno, poi un
solo PDF con tutti i lavoratori. Il filtro del salone è disponibile anche nei
caricamenti singoli/multipli già esistenti e nell'elenco dei collaboratori.

## Flusso

1. Analisi di un PDF fino a **15 MB e 120 pagine**. Il codice fiscale esatto o il
   nome completo possono proporre un destinatario. Il codice fiscale e il testo
   del cedolino restano sul server e non vengono inclusi nella risposta API.
2. Revisione di ogni pagina con anteprima, destinatario modificabile, esclusione
   esplicita e riepilogo delle pagine per lavoratore. Le scansioni senza testo e i
   nomi ambigui richiedono assegnazione manuale. Non vengono usati servizi AI/OCR.
3. Conferma amministrativa prima della consegna. Pagine riconosciute tramite un
   codice fiscale esatto non possono essere attribuite a un altro lavoratore.
4. Separazione fisica delle pagine e salvataggio di **un PDF individuale per
   lavoratore**; le pagine della stessa persona vengono unite. La ricostruzione
   tramite Poppler conserva il contenuto visibile e scarta risorse, allegati e
   riferimenti a pagine altrui. PDF cifrati o con moduli interattivi sono rifiutati.
5. Documento, notifica interna e avanzamento vengono salvati nella stessa
   transazione. Push/WhatsApp vengono tentati dopo il salvataggio, con il flusso
   delle notifiche già esistente. Un problema di consegna esterna non duplica il
   documento o la notifica interna.

## Riservatezza e archivio

Le operazioni di importazione accettano le origini HTTPS esatte di Staff Hub,
con e senza `www`, anche quando Coolify espone a Next un URL interno del
container. Il controllo non considera attendibili gli header Host inoltrati.
In sviluppo è consentita anche l'origine locale esatta, inclusi schema e porta;
questa eccezione è disabilitata in produzione. Autenticazione, ruolo attivo e
proprietà della bozza vengono verificati separatamente.

Il PDF completo è conservato temporaneamente su Drive in **Cedolini riservati
Staff Hub**, sotto la cartella documenti configurata. Non viene associato al
profilo di alcun lavoratore. L'anteprima server richiede il login attuale, un ruolo
di caricamento attivo e l'identità di chi ha iniziato l'importazione.

Il nuovo helper non crea autorizzazioni pubbliche. Verifica file, cartella e tutti
gli antenati, rifiutando permessi `anyone` o `domain`, comprese le autorizzazioni
ereditate e paginate. I download individuali usano gli endpoint autenticati
esistenti. Il comportamento dei vecchi documenti e dei vecchi helper Drive non
viene modificato.

La revisione scade dopo un'ora. Alla chiusura o alla consegna completata, il PDF
completo viene spostato nel cestino recuperabile di Drive. Ogni nuova importazione
programma la pulizia di massimo tre sorgenti scadute/rimaste da pulire. Non esiste
un cron di cancellazione: una bozza abbandonata resta privata finché passa una
successiva pulizia. Gli esiti delle consegne restano come metadati in `settings`
per consentire controlli e ripresa; non è richiesta una migrazione di schema.

## Duplicati e ripresa

- Un cedolino già presente per lavoratore/mese/anno viene segnalato e saltato;
  non viene sostituito automaticamente.
- Il pulsante di ripresa conserva gli abbinamenti accettati e completa solo i
  destinatari mancanti. Una bozza già avviata non può cambiare manifest.
- Un lock della bozza impedisce invii paralleli. Un lock per lavoratore/periodo
  protegge anche due importazioni nuove avviate da PDF diversi.
- Il vecchio endpoint di caricamento singolo non partecipa al lock del nuovo
  flusso: evitare caricamenti contemporanei dello stesso periodo tra i due
  percorsi. In caso di esito di commit incerto un file privato può restare orfano;
  viene conservato per evitare di cestinare un documento forse già committato.

## Esecuzione e verifiche

`pdf-lib` è una dipendenza runtime. Il container installa `poppler-utils`
(`pdftotext` e `pdftocairo`). In sviluppo, i percorsi dei binari possono essere
indicati tramite `PAYROLL_PDFTOTEXT_BIN` e `PAYROLL_PDFTOCAIRO_BIN`.

Non sono richieste nuove credenziali: viene riusato l'accesso Drive configurato.
Facoltativamente `GOOGLE_DRIVE_PAYROLL_FOLDER_ID` indica una diversa radice
privata; altrimenti viene usata `GOOGLE_DRIVE_DOCUMENTS_FOLDER_ID` e il fallback
già in uso nel progetto. Una radice pubblica blocca l'importazione.

Test automatici con PDF e lavoratori fittizi verificano abbinamenti ambigui,
separazione e assenza di contenuti altrui, accessi negati, limiti, saloni,
transazioni, notifiche, invii parziali, ripresa e conflitti. Le prove dello storage
simulano anche permessi pubblici ereditati. Nessun test automatico pubblica
cedolini reali.

Per il collaudo operativo: scegliere il mese e il salone, caricare un PDF,
controllare le pagine, risolvere tutte le assegnazioni e confermare la consegna.
Verificare il documento dal profilo del destinatario e l'assenza di accesso per un
altro lavoratore. Ricaricando lo stesso PDF, i cedolini già presenti devono essere
saltati.
