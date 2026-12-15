"""Atualiza apenas o catálogo público. Nunca substitui uma cópia válida em caso de falha."""
import json
import os
import urllib.request
from pathlib import Path
from datetime import datetime, timezone

URL = "https://materiais.163-176-228-150.sslip.io:8443/v1/app/materials"
destino = Path("data/catalogo.json")
requisicao = urllib.request.Request(URL, headers={"Accept": "application/json"})
with urllib.request.urlopen(requisicao, timeout=45) as resposta:
    dados = json.load(resposta)
itens = dados.get("materials")
if not isinstance(itens, list) or not itens:
    raise ValueError("Catálogo vazio ou inválido")
for item in itens:
    if (not isinstance(item, dict) or
        not all(isinstance(item.get(k), str) and item[k].strip()
                for k in ("codigo", "descricao", "almoxarifado")) or
        not isinstance(item.get("disponivel"), bool)):
        raise ValueError("Material inválido")
# Publicar exclusivamente campos públicos necessários ao aplicativo.
publico = {
    "update_id": dados.get("update_id"),
    "updated_at": dados.get("updated_at"),
    "sincronizado_em": datetime.now(timezone.utc).isoformat(),
    "materials": [{k: item[k] for k in ("codigo", "descricao", "almoxarifado", "disponivel")}
                  for item in itens],
}
destino.parent.mkdir(parents=True, exist_ok=True)
temporario = destino.with_suffix(".tmp")
temporario.write_text(json.dumps(publico, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
os.replace(temporario, destino)
print(f"Catálogo validado e atualizado: {len(itens)} registros")

