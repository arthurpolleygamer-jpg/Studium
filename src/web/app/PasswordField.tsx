import { useState } from 'react';

/** Campo de senha com "mostrar": menos erro de digitação no celular. O botão fica fora do <label> para não entrar no nome do campo. */
export function PasswordField({ label, hint, name, value, onChange, autoComplete }: { label: string; hint?: string; name: string; value: string; onChange: (v: string) => void; autoComplete: string }) {
  const [show, setShow] = useState(false); const id = `campo-${name}`;
  return (
    <div className="field"><label className="field-label" htmlFor={id}>{label}</label>
      <div className="pw"><input id={id} className="input" name={name} type={show ? 'text' : 'password'} value={value} autoComplete={autoComplete} maxLength={128} required aria-describedby={hint ? `${id}-dica` : undefined} onChange={(e: { target: { value: string } }) => onChange(e.target.value)} />
        <button type="button" className="pw-btn small" aria-label={show ? 'Ocultar senha' : 'Mostrar senha'} onClick={() => setShow(!show)}>{show ? 'Ocultar' : 'Mostrar'}</button></div>
      {hint ? <span className="field-hint" id={`${id}-dica`}>{hint}</span> : null}
    </div>
  );
}
