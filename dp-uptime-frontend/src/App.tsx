import { Route, Routes } from 'react-router-dom';
import Dashboard from './pages/Dashboard';
import Tracker from './pages/Tracker';
import Validator from './pages/Validator';
import AutheticateValidator from './pages/AutheticateValidator';
import GetStarted from './pages/GetStarted';
import WebsiteDetail from './pages/WebsiteDetail';
import MusicComponent from './components/MusicComponent';
import { useTheme } from './hooks/ThemeContext';
import OwlwatchLoader from './pages/Loading';
import { useEffect } from 'react';

function App() {
  const { isDark } = useTheme();

  function RedirectToDocs() {
    useEffect(() => { window.location.href = "https://owl-watch.hashnode.space/"; }, []);
    return null;
  }

  return (
    <div>
      <Routes>
        <Route path='/' element={<Dashboard />} />
        <Route path='/tracker' element={<Tracker />} />
        <Route path='/website/:id' element={<WebsiteDetail />} />
        <Route path='/validator' element={<Validator />} />
        <Route path='/become-validator' element={<AutheticateValidator />} />
        <Route path='/get-started' element={<GetStarted />} />
        <Route path="/docs" element={<RedirectToDocs />} />
        <Route path='/loading' element={<OwlwatchLoader />} />
      </Routes>
      <MusicComponent isDark={isDark} />
    </div>
  );
}

export default App;
