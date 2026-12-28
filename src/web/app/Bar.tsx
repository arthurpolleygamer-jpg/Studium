/** Preenchimento de barra de progresso. Desliza com `transform` (não `width`): a placa gráfica anima sem recalcular a página a cada quadro. */
export const Bar = ({ pct, color }: { pct: number; color?: string }) => <span style={{ transform: `translateX(${Math.max(0, Math.min(100, pct)) - 100}%)`, ...(color ? { background: color } : {}) }} />;
