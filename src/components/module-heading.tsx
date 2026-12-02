import type { ReactNode } from "react";

type Props = {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
};

export function ModuleHeading({ eyebrow, title, description, actions }: Props) {
  return (
    <header className="module-heading">
      <div className="module-heading-copy">
        {eyebrow && <p className="module-eyebrow">{eyebrow}</p>}
        <h1>{title}</h1>
        <p>{description}</p>
      </div>
      {actions && <div className="module-heading-actions">{actions}</div>}
    </header>
  );
}
