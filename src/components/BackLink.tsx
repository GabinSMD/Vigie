import { Link } from 'react-router-dom';
import { Icon } from './Icon';

export function BackLink({ to, label }: { to: string; label: string }) {
  return (
    <Link className="btn back" to={to}>
      <Icon name="back" />
      {label}
    </Link>
  );
}
