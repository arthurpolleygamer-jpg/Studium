import { Logo, Wordmark } from '../icons';
import { Banner } from '../../shared/ui';

/** Primeira tela (design "1 Onboarding"): trilha de estrelas, promessa e duas portas de entrada. */
export function Welcome({ notice, onStart, onLogin }: { notice: string | null; onStart: () => void; onLogin: () => void }) {
  return (
    <main className="screen welcome">
      {notice ? <Banner kind='ok'>{notice}</Banner> : null}
      <div className="row"><Logo /><Wordmark /></div>
      <div className="hero-art">
        <svg width="342" height="320" viewBox="0 0 342 320" role="img" aria-label="Uma trilha de estrelas subindo, três já acesas e a próxima em destaque">
          <circle cx="30" cy="40" r="1.5" fill="#A3A8CF" opacity=".5" /><circle cx="300" cy="30" r="1.5" fill="#A3A8CF" opacity=".5" /><circle cx="318" cy="150" r="2" fill="#A3A8CF" opacity=".4" /><circle cx="18" cy="200" r="2" fill="#A3A8CF" opacity=".4" /><circle cx="120" cy="20" r="1.5" fill="#A3A8CF" opacity=".4" /><circle cx="60" cy="300" r="1.5" fill="#A3A8CF" opacity=".4" />
          <path d="M50 280 C 110 250, 100 200, 150 190 S 230 160, 200 110" fill="none" stroke="#FFC24B" strokeWidth="2.5" strokeLinecap="round" />
          <path d="M200 110 S 250 60, 290 40" fill="none" stroke="#2C3160" strokeWidth="2.5" strokeLinecap="round" strokeDasharray="3 7" />
          <circle cx="50" cy="280" r="14" fill="#FFC24B" /><path d="M44 280l4 4 8-9" fill="none" stroke="#0E1024" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="150" cy="190" r="14" fill="#FFC24B" /><path d="M144 190l4 4 8-9" fill="none" stroke="#0E1024" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
          <circle cx="200" cy="110" r="34" fill="rgba(106,90,249,.2)" /><circle cx="200" cy="110" r="22" fill="#6A5AF9" /><polygon points="200,98 203,106 212,107 205,113 207,122 200,117 193,122 195,113 188,107 197,106" fill="#fff" />
          <circle cx="290" cy="40" r="12" fill="#171A33" stroke="#2C3160" strokeWidth="2" strokeDasharray="3 4" />
        </svg>
      </div>
      <h1 className="display">Sua prova, em pequenos passos.</h1>
      <p className="lead">Uma trilha guiada e um mapa que mostra o quanto você já avançou. Você escolhe o tempo que tem por dia.</p>
      <button type="button" className="btn btn-primary btn-lg" onClick={onStart}>Começar</button>
      <button type="button" className="btn btn-link" onClick={onLogin}>Já tenho conta</button>
    </main>
  );
}
