import { createRoot } from 'react-dom/client';
import { ErrorBoundary, LoadFailed } from './shared/ErrorBoundary';
import { setupPwa } from './app/pwa';

// Cada aplicação é carregada sob demanda: estudantes não baixam o código do painel da equipe (/admin).
const container = document.getElementById('root');
if (!container) throw new Error('Elemento #root não encontrado');
const root = createRoot(container);

if (location.pathname === '/admin' || location.pathname.startsWith('/admin/')) {
  void import('./admin/AdminApp').then(({ AdminApp }) => root.render(<ErrorBoundary home="/admin"><AdminApp /></ErrorBoundary>), () => root.render(<LoadFailed />));
} else {
  setupPwa(); // antes do import: o convite de instalação pode chegar cedo
  void import('./app/App').then(({ App }) => root.render(<ErrorBoundary home="/hoje"><App /></ErrorBoundary>), () => root.render(<LoadFailed />));
}
