import { HashRouter, Route, Routes } from 'react-router';
import { DemoRoot } from './surfaces/DemoRoot';
import { RealRoot } from './surfaces/RealRoot';

export function App() {
  return (
    <HashRouter>
      <Routes>
        <Route path="/demo/*" element={<DemoRoot />} />
        <Route path="/*" element={<RealRoot />} />
      </Routes>
    </HashRouter>
  );
}
