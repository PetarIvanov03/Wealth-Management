import { HashRouter, Route, Routes } from 'react-router';
import { DemoRoot } from './surfaces/DemoRoot';
import { RealRoot } from './surfaces/RealRoot';
import { PreferencesProvider } from './ui/preferences';
import { ToastProvider } from './ui/Toast';

export function App() {
  return (
    <PreferencesProvider>
      <ToastProvider>
        <HashRouter>
          <Routes>
            <Route path="/demo/*" element={<DemoRoot />} />
            <Route path="/*" element={<RealRoot />} />
          </Routes>
        </HashRouter>
      </ToastProvider>
    </PreferencesProvider>
  );
}
