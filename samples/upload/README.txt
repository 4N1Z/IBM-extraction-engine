Upload pack: drag these into http://localhost:3000 during the pitch.
Synthetic documents (fictional companies). Each has an answer key next to it.

  MLE-EXP-0472_clean.pdf          clean, three products       -> straight-through, no flags
  MLE-EXP-0479_short-shipped.pdf  PL ships 2,850 of 3,000      -> review, R4 (quantity, invoice vs packing list)
  MLE-EXP-0485_bl-errors.pdf      B/L consignee + container    -> review, R7 (container check digit) + R10 (parties)
  IHS-EXP-0031_spices-clean.pdf   new exporter, KGS, Jeddah    -> straight-through, no flags

Before the pitch, with the engine running:   npm --prefix server run upload:check
