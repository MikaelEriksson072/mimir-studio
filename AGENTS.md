# Projektöversikt
- **Mål:** Mimir Studio är ett Windows-program som samlar allt man behöver för att arbeta med Commodore 64. Det gör gamla program till källkod som går att läsa, ändra och bygga till exakt samma bytes igen, och i samma fönster kan man skriva, rita, komponera och testa nytt. Det här finns idag:
  - **Re-assembler:** öppnar program, diskar, band, cartridges och VICE-snapshots. Hittar kod, grafik, musik och text, och exporterar till Kick Assembler eller 64tass.
  - **Assembler:** egna projekt i Kick Assembler eller 64tass. Ett projekt blir ett program, en cartridge eller en disk som laddas i delar med Spindle.
  - **Debugger:** en hel emulerad C64 med diskdrive och datasette. Stegar framåt och bakåt, med brytpunkter, snapshots, rastervyer och sökning efter fusk.
  - **Paint:** sprites, tecken och bitmaps ritas direkt i sina bilder, textskärmar i skärmeditorn, och PC-bilder görs om till C64-bilder.
  - **SID:** SidTracker med egna projekt, en egen SID-spelare, och `.sid`-filer både in och ut.
  - **Disk och band:** filhanterare, avbilder som kan ändras, igenkänning av laddare och kopieringsskydd, uppackaren Sindri och packaren Brokkr.
  - **Runtomkring:** skript i 6510-assembler, JavaScript och Python, bibliotek, Git, C64 Ultimate över nätverket och en MCP-server för AI-klienter.
  - **Principer (spec 1):** exporten är byte-exakt, listningen och källkoden är samma rader, analysen visar varför den tror något, och användaren har sista ordet.
- **Teknik/struktur:** TypeScript i ett pnpm-monorepo. Appen använder Electron, React, Zustand, Monaco och Web Workers. Testerna är Vitest och Playwright.
  - `packages/core`: motorn, utan DOM. Filer och processer används bara i `packages/core/src/node`.
  - `packages/sindri`: uppackaren, och den emulerade C64 som debuggern också kör i. `packages/brokkr`: packaren. Båda är kopior av egna GitHub-projekt: ändringar görs här och förs över dit efteråt.
  - `packages/cli`: kommandot `mimir`, för analys, export och verifiering utan fönster.
  - `apps/desktop`: appen. `electron/main` sköter filer, processer och nätverk, `src` är fönstret, och `shared/ipc.ts` är kontraktet mellan dem. Vitest ligger i `test` och Playwright i `e2e`.
  - `docs`: `spec.md` säger vad allt gör, `DEVELOPMENT.md` hur det är byggt och testas, och `manual/` är användarens manual. `scripting-api.md` genereras med `pnpm --filter @mimir/desktop docs:api`.
  - `fixtures`: program, diskar, band och cartridges som testerna läser.
  - **Språk:** gränssnitt, manual, kodkommentarer och commits är på engelska. `docs/spec.md` och den här filen är på svenska.
  - **Kommandon:** `pnpm dev` startar appen. `pnpm typecheck` och `pnpm test` kontrollerar alla paket. `pnpm --filter @mimir/desktop e2e` bygger appen och testar gränssnittet. `pnpm --filter @mimir/desktop package` gör installationsfilen.
  - **Flera agenter samtidigt:**
    - Agenter i samma mapp delar filer och bygget i `apps/desktop/out`, så `git status` kan visa andras ändringar. En agent i en egen worktree ser bara det som är committat.
    - Nästan alla ändringar rör `docs/spec.md`. Man krockar också lätt i `packages/core/src/index.ts`, `docs/DEVELOPMENT.md`, `apps/desktop/src/App.tsx`, `apps/desktop/src/components/AssemblerView.tsx` och `apps/desktop/electron/main/schemas.ts`.
    - Tunga tester på samma gång ger falska fel: tester med fem sekunders gräns faller (oftast `git.test.ts` och `files.test.ts`), och e2e-testerna delar Windows urklipp.

Var delarna ligger, så att agenter kan ta varsin:

| Del | Motorn (`packages/core/src`) | Fönstret (`apps/desktop/src`) | Spec |
|---|---|---|---|
| Re-assembler | `analyze/`, `render/`, `verify/`, `project.ts` | `components/{Listing,SourceView,Inspector}.tsx`, `store/project.ts` | 8–12 |
| Assembler | `asm-*.ts`, `spindle/`, `cart-project/` | `components/{AssemblerView,SpindleView,CartView}.tsx`, `components/Asm*.tsx`, `store/asmlink.ts` | 10.7 |
| Debugger | `asm-c64.ts`, `reasm-debug.ts`, `cheats.ts`, `c64/vic-*.ts` | `components/{ReasmDebug,ScriptDebug,ScriptScreen,CheatsView}.tsx` | 10.7, 13.2c–13.2h, 13.2m |
| Paint | `screen-doc.ts`, `gfx-pic.ts`, `c64/picture-*.ts` | `components/{MemoryGfx,ScreenEdit,PictureConvert}.tsx` | 10.9, 13.5w, 14.5 |
| SID | `tracker/`, `c64/sid-*.ts`, `c64/tune-player.ts` | `components/tracker/`, `lib/tracker-*.ts`, `store/tracker.ts` | 8.6, 10.10, 10.11 |
| Disk och band | `c64/{d64,diskedit,tap,t64,container}.ts`, `analyze/loaders.ts` | `components/{FileManager,FilePicker,DirArt}.tsx` | 8.11c, 13.5 |
| Skript | `script*.ts` | `components/Script*.tsx`, `workers/script.worker.ts` | 10.3 |
| Bibliotek | `library*.ts`, `code-library.ts` | `components/Library*.tsx`, `components/CodeLib*.tsx` | 10.6, 10.8 |
| C64 Ultimate | `ultimate*.ts` | `components/Ultimate*.tsx`, `lib/ultimate*.ts` | 13.2i–13.2l |
| MCP | `mcp*.ts` | `components/Mcp.tsx`, `lib/mcp-*.ts` | 13.11 |

## Regler för AI-assistenter
- Läs alltid hela denna fil innan du gör ändringar.
- Ändra bara de filer som behövs för aktuell uppgift.
- Uppdatera alltid avsnittet "Aktuell status" längst ner när du är klar.

## Aktuell status
- **Senast uppdaterad av:** Claude (2027-01-01)
- **Pågår just nu:** En rad per agent: vem, när, vad och vilka filer. Skriv din rad innan du börjar och ta bort den när du är klar.
  - Inget pågår.
- **Precis gjort:** Sindris eget projekt har fått ändringarna som gjorts i `packages/sindri` sedan 18 december, till och med f5c98633. `src/`, `test/` och `data/` är lika i båda igen. Committad där (c078438) och pushad.
  - Innan dess: Ett nytt Assembler-projekt kan vara ett program eller en cartridge (Standard 8K/16K, Magic Desk, EasyFlash, Ocean, C64GS). En cartridge får källor som startar direkt, och fliken Cartridge bygger den. Spec 10.7 *Cartridge-projekt*. Installerad, committad (2c099844) och pushad.
  - Även: FTP-testet för en firmware med bara LIST föll sedan 1 januari 2027, för den påhittade serverns klocka stod fast på 2026. Den följer nu datorns. Bara `packages/core/test/ftp.test.ts` och `test/helpers/fake-ftp.ts` är ändrade. Committad (31ea9ccd).
- **Nästa steg:** Användaren provar cartridge-projekten; fler projekttyper läggs till som rader i `AsmProjectType.tsx`.