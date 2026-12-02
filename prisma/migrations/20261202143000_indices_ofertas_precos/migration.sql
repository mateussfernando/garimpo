-- Índices nas consultas quentes de offers e price_points (Vitrine, fila de conferência, histórico 30d e Painel). Só acrescenta.

-- CreateIndex
CREATE INDEX "offers_created_at_idx" ON "offers"("created_at");

-- CreateIndex
CREATE INDEX "offers_verify_created_idx" ON "offers"("verify_status", "created_at");

-- CreateIndex
CREATE INDEX "offers_product_created_idx" ON "offers"("product_id", "created_at");

-- CreateIndex
CREATE INDEX "price_points_product_observed_idx" ON "price_points"("product_id", "observed_at");

-- CreateIndex
CREATE INDEX "price_points_observed_at_idx" ON "price_points"("observed_at");
