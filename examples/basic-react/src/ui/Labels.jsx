export function Eyebrow({ children }) {
  return <span className="eyebrow">{children}</span>;
}

export function TourAction({ children, onClick, disabled = false }) {
  return <button type="button" className="tour-button" disabled={disabled} onClick={onClick}>{children}</button>;
}
