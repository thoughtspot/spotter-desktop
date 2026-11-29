import React from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './styles.css';
// Only the weights styles.css uses, and only the Latin subsets: this app's own
// UI is English, and the embedded Spotter brings its own fonts. The per-weight
// entry points (inter/400.css) pull in every script Inter covers. latin-ext
// comes first so that plain latin, declared last, is the face tried first;
// anything outside both falls back to the system font.
import '@fontsource/inter/latin-ext-400.css';
import '@fontsource/inter/latin-ext-500.css';
import '@fontsource/inter/latin-ext-600.css';
import '@fontsource/inter/latin-400.css';
import '@fontsource/inter/latin-500.css';
import '@fontsource/inter/latin-600.css';

const root = createRoot(document.getElementById('root'));
root.render(<App />);
