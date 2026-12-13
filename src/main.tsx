import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import { LandingPage } from './components/LandingPage.tsx';
import './index.css';

const currentPath = window.location.pathname.replace(/\/+$/, '') || '/';
const clinicRoute = currentPath === '/clinic';

createRoot(document.getElementById('root')!).render(clinicRoute ? <App /> : <LandingPage />);
