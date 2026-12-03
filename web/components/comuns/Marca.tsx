/**
 * Marca textual do Sentinela. Fica no lugar do logo da Sicredi: o Sentinela é um protótipo
 * acadêmico do Desafio Sicredi, sem vínculo oficial com a Sicredi, então não usa a marca dela.
 */

import { MARCA, MARCA_SELO } from "@/lib/textos";

interface PropsMarca {
  /** Texto branco, para fundos verdes. */
  clara?: boolean;
  className?: string;
}

export function Marca({ clara = false, className }: PropsMarca) {
  const classes = ["sc-marca", clara ? "sc-marca--clara" : "", className ?? ""]
    .filter(Boolean)
    .join(" ");
  return (
    <span className={classes}>
      {MARCA}
      <small className="sc-marca__selo">{MARCA_SELO}</small>
    </span>
  );
}
