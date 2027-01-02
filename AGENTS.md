# Projektöversikt
- **Mål:** Mimir Studio är ett Windows-program som samlar allt man behöver för att arbeta med Commodore 64. Det gör gamla program till källkod som går att läsa, ändra och bygga till exakt samma bytes igen, och i samma fönster kan man skriva, rita, komponera och testa nytt. Det här finns idag:
  - **Re-assembler:** öppnar program, diskar, band, cartridges och VICE-snapshots. Hittar kod, grafik, musik och text, och exporterar till Kick Assembler eller 64tass.
  - **Assembler:** egna projekt i Kick Assembler eller 64tass. Ett projekt blir ett program, en cartridge eller en disk som laddas i delar med Spindle.
  - **Debugger:** en hel emulerad C64 med diskdrive och datasette. Stegar framåt och bakåt, med brytpunkter, snapshots, rastervyer och sökning efter fusk.
  - **Paint:** ett ritprogram för alla bildlägen Mimir känner till. Bitmaps, tecken och sprites ritas i lager, också i bordern, och blir animationer. Där finns penslar som rör sig, hjälp när en ruta får för många färger, och egna färgpaletter som går att skicka till en C64 Ultimate. Textskärmar ritas i skärmeditorn, och PC-bilder görs om till C64-bilder.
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
| Paint | `paint/`, `screen-doc.ts`, `gfx-pic.ts`, `c64/picture-*.ts` | `components/paint/`, `lib/paint-*.ts`, `store/paint.ts`, `components/{MemoryGfx,ScreenEdit,PictureConvert}.tsx` | 10.9, 10.12, 13.5w, 14.5 |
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
- **Senast uppdaterad av:** Claude (2027-01-02)
- **Pågår just nu:** En rad per agent: vem, när, vad och vilka filer. Skriv din rad innan du börjar och ta bort den när du är klar.
  - Inget pågår.
- **Precis gjort:** **Paint över MCP** (spec 13.11 och 10.12, manual del 16 och 18, `DEVELOPMENT.md` punkt 100): sju verktyg, `paint_picture`, `paint_look`, `paint_kit`, `paint_draw`, `paint_edit`, `paint_play` och `paint_file`, så MCP-servern har trettiotre. En AI-klient ser bilden, ritar med Paints egna verktyg eller med en hel SVG, ändrar lager, bildrutor, färger och paletter, animerar, rättar det som är för många färger, sparar och exporterar. Ett anrop är ett steg i Undo, och dialogen visar bilden före och efter. *MCP* i Paints rad öppnar terminalen bredvid bilden. Motorn är `packages/core/src/mcp-paint*.ts` och `paint/tools.ts` (det handen och klienten ritar med är samma funktioner), fönstret `lib/mcp-paint.ts`, `lib/paint-mcp.ts` och `components/paint/PntMcp.tsx`. Rättat på vägen: *Over the edges* gällde inte former. Typkontroll, enhetstester och e2e går igenom 2027-01-02, och 69 e2e mot både den paketerade och den installerade appen. Paketerad i `release/0.21.0` (de släppta filerna ligger alltså inte kvar där, bara på GitHub) och installerad hos användaren 2027-01-02. Committad och pushad. Ej provat med den riktiga Claude Code.
  - Innan dess: **0.21.0** är släppt på GitHub (pre-release, taggen v0.21.0 på 64ace4d6) med portable och setup. Nytt sedan 0.20.0: Paint, cartridge-projekten och ändringarna i SidTracker. Typkontroll, enhetstester och e2e mot den paketerade appen är körda. Tre e2e-tester och fyra av `git.test.ts` och `files.test.ts` föll under belastning och gick igenom när de kördes om.
  - Innan dess: Punkt 9 för **Cartridge-projekt** klar (Gemini; installerad, committad a0ccd56e och pushad): inaktuell `Show Spindle`/`Show Cartridge` filtreras nu bort ur Command Palette med samma villkor som flikraden (`apps/desktop/src/App.tsx`), och täcks av e2e-tester för cartridge-, program- och Spindle-projekt (`apps/desktop/e2e/cartridge-project.spec.ts`, `apps/desktop/e2e/spindle.spec.ts`). Verifierat 2027-01-02 med `pnpm typecheck`, cartridge-enhetstester (105/105) samt `cartridge-project.spec.ts` + `spindle.spec.ts` (10/10). Alla 9 review-punkter för Cartridge-projekt är nu klara.
  - Innan dess: **Paint** är byggt (spec 10.12, manual del 18): ett ritprogram i en egen flik i alla projekt, med alla bildlägen, lager av sprites, bordern, animation, penslar som rör sig, hjälp med färggränserna, egna paletter, och export som program eller källkod. Motorn ligger i `packages/core/src/paint/` och fönstret i `components/paint/`, `lib/paint-*.ts` och `store/paint.ts`. Flikraden har fått nya gränser (`styles/app.css`, spec 14.1), för Paint är en flik till. Typkontroll, enhetstester och e2e går igenom 2027-01-02, också med cartridge-fixarna nedan. Installerat hos användaren, committat (364c6846) och pushat 2027-01-02. Ej provat på en riktig C64 eller C64 Ultimate.
  - Innan dess: Åtgärdade 8 review-punkter för **Cartridge-projekt** (Gemini; installerade, committade a0ccd56e och pushade): borttagna/omdöpta etiketter rensas ur `cart.asm` (`include.ts`); `Window`/`Bank` förblir redigerbara vid byte av cartridge-typ (`CartView.tsx`); Ocean med automatisk storlek som växer till 512 KB räknar om BASIC-layouten och `cartOfProgram` skiljer 32/128 KB från 512 KB (`project.ts`, `profiles.ts`); `Window: ROML` med explicit offset tillåter inte spill in i ROMH (`project.ts`); egen EasyFlash Ultimax-start (`ownStart`) går nu att debugga (`project.ts`, `debug.ts`, `asm-c64.ts`, `useCartWork.ts`); varning vid RAM-start under KERNAL/BASIC och bredare tester (`project.ts`, `cart-project*.test.ts`); null-skydd i `startMade`/`PartsWorkIn.start` och byte-exakt span-kontroll vid extern assembler (`useParts.ts`, `useCartWork.ts`, `AssemblerView.tsx`); NFD-normalisering i `cartTitle`, direkt `of` från `room.clash` samt stabilare radnycklar och icke-negativ `Offset`-placeholder (`project.ts`, `CartView.tsx`).
  - Innan dess: Sindris eget projekt har fått ändringarna som gjorts i `packages/sindri` sedan 18 december, till och med f5c98633. `src/`, `test/` och `data/` är lika i båda igen. Committad där (c078438) och pushad.
  - Innan dess: Ett nytt Assembler-projekt kan vara ett program eller en cartridge (Standard 8K/16K, Magic Desk, EasyFlash, Ocean, C64GS). En cartridge får källor som startar direkt, och fliken Cartridge bygger den. Spec 10.7 *Cartridge-projekt*. Installerad, committad (2c099844) och pushad.
  - Även: FTP-testet för en firmware med bara LIST föll sedan 1 januari 2027, för den påhittade serverns klocka stod fast på 2026. Den följer nu datorns. Bara `packages/core/test/ftp.test.ts` och `test/helpers/fake-ftp.ts` är ändrade. Committad (31ea9ccd).
- **Nästa steg:** Användaren provar Paint, också med en AI-klient, och cartridge-projekten. Den installerade versionen säger 0.21.0 men har mer än den som är släppt på GitHub: Paint över MCP. Fler projekttyper läggs till som rader i `AsmProjectType.tsx`.