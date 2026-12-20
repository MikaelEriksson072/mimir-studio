import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource/ibm-plex-sans/400.css';
import '@fontsource/ibm-plex-sans/400-italic.css';
import '@fontsource/ibm-plex-sans/500.css';
import '@fontsource/ibm-plex-sans/600.css';
import '@fontsource/jetbrains-mono/400.css';
import '@fontsource/jetbrains-mono/500.css';
import '@fontsource/jetbrains-mono/700.css';
import '@fontsource/silkscreen/400.css';
import './styles/tokens.css';
import './styles/app.css';
import './styles/views.css';
import './styles/scripts.css';
import './styles/library.css';
import './styles/assembler.css';
import './styles/debugger.css';
import './styles/media.css';
import './styles/cheats.css';
import './styles/files.css';
import './styles/screenedit.css';
import './styles/tailwind.css';
import { App } from './App';
import { FilePickerHost } from './components/FilePicker';

// (Mimir's own file picker beside the app, so that the start screen's dialogs have it too: spec 13.5v)
createRoot(document.getElementById('root')!).render(<StrictMode><App /><FilePickerHost /></StrictMode>);
