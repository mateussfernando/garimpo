-- Fase 3, nível 2 (02/12): código do modelo do fabricante nas ofertas (src/lib/modelo.ts). Só acrescenta.
ALTER TABLE "offers" ADD COLUMN "modelo" TEXT;

-- CreateIndex
CREATE INDEX "offers_modelo_idx" ON "offers"("modelo");
