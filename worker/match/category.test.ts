import { describe, expect, it } from "vitest";
import { categorize } from "./category";

describe("categorize: regras determinísticas", () => {
  it("classifica pelo primeiro termo do produto e respeita categorias separadas", () => {
    expect(categorize("CORRE - Monitor Gamer LG UltraGear 27 180Hz")).toBe("informatica");
    expect(categorize("Amazon - Notebook Lenovo IdeaPad Slim 3 i5 16GB SSD 512GB")).toBe("notebooks");
    expect(categorize("Smart TV Samsung 55 4K QLED")).toBe("tv-video");
    expect(categorize("PlayStation 5 Slim Edição Digital")).toBe("games");
    expect(categorize("Air Fryer Mondial 4L Preta")).toBe("cozinha");
  });

  it("desempata pelo termo mais longo na mesma posição (Monitor de Áudio != Informática)", () => {
    expect(categorize("Monitor de Áudio Edifier R1000T4")).toBe("audio");
  });

  it("ignora termo depois de preposição (acessório/kit não herda a categoria do objeto)", () => {
    expect(categorize("Capa protetora para iPhone 15 Pro Max")).toBeNull();
    expect(categorize("Kit com Shampoo Anticaspa 400ml")).toBeNull();
  });

  it("devolve null quando nenhuma regra serve (fica para a IA em lote)", () => {
    expect(categorize("Item misterioso XYZ 2026")).toBeNull();
    expect(categorize("")).toBeNull();
  });
});
