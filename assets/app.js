import { ilustracao } from "./ilustracoes.js?v=1"

const $ = id => document.getElementById(id)
const CHAVE_LISTA = "almoxarifadoListaV3"
const CHAVE_CATALOGO = "almoxarifadoCatalogoApiV1"
const API_MATERIAIS = "https://materiais.163-176-228-150.sslip.io:8443/v1/app/materials"
const TAMANHO_PAGINA = 30
const TEMA_SALVO = "tema"
let materiais = []
let encontrados = []
let exibidos = 0
let lista = []
let temporizadorBusca
let focoAnterior = null

function normalizar(texto) {
  return String(texto ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("pt-BR").trim()
}

function materialSeguro(item) {
  if (!item || !item.codigo || !item.descricao || !item.almoxarifado) return null
  return {
    codigo: String(item.codigo).trim(),
    descricao: String(item.descricao).trim(),
    almoxarifado: String(item.almoxarifado).trim().toUpperCase(),
    disponivel: item.disponivel === true,
    busca: normalizar(String(item.codigo) + " " + String(item.descricao))
  }
}

function lerJson(chave) {
  try { return JSON.parse(localStorage.getItem(chave) || "null") } catch { return null }
}

function guardarJson(chave, valor) {
  try { localStorage.setItem(chave, JSON.stringify(valor)) } catch { /* Quota ou modo privado: o app continua na memória. */ }
}

function chave(item) { return item.codigo + "|" + item.almoxarifado }

function restaurarLista() {
  const salva = lerJson(CHAVE_LISTA) ?? lerJson("listaSolicitacao")
  try {
    localStorage.removeItem("listaSolicitacao")
    localStorage.removeItem("materiaisCacheLocal")
    localStorage.removeItem("almoxarifadoCatalogoV3")
    localStorage.removeItem("usuarioLogado")
  } catch { /* Armazenamento indisponível. */ }
  if (!Array.isArray(salva)) return
  lista = salva.map(item => {
    const material = materialSeguro(item)
    const quantidade = Math.min(999, Math.max(1, Number.parseInt(item?.quantidade, 10) || 1))
    return material && { ...material, quantidade }
  }).filter(Boolean)
  atualizarLista()
}

let atualizandoCatalogo = false
let ultimaTentativa = 0
let ultimoCatalogo = null

function validarCatalogo(dados) {
  const itens = dados?.materials ?? dados?.materiais
  if (!Array.isArray(itens) || !itens.length) throw new Error("Catálogo inválido")
  const seguros = itens.map(materialSeguro)
  if (seguros.some(item => !item) || itens.some(item => typeof item.disponivel !== "boolean")) {
    throw new Error("Material inválido")
  }
  return seguros
}

async function consultarCatalogo(url, tempo) {
  const controlador = new AbortController()
  const limite = setTimeout(() => controlador.abort(), tempo)
  try {
    const resposta = await fetch(url, { cache: "no-cache", signal: controlador.signal })
    if (!resposta.ok) throw new Error("HTTP " + resposta.status)
    const dados = await resposta.json()
    return { materiais: validarCatalogo(dados), atualizadoEm: dados.updated_at || dados.atualizadoEm }
  } finally {
    clearTimeout(limite)
  }
}

function aplicarCatalogo(dados, confirmado) {
  const buscaAtual = $("busca").value
  const localAtual = $("almoxarifado").querySelector("input:checked")?.value || ""
  ultimoCatalogo = dados
  materiais = dados.materiais
  // Só uma consulta bem-sucedida à API confirma alterações na disponibilidade.
  let removidos = false
  if (confirmado) {
    const disponiveis = new Set(materiais.filter(item => item.disponivel).map(chave))
    const tamanho = lista.length
    lista = lista.filter(item => disponiveis.has(chave(item)))
    removidos = tamanho !== lista.length
    if (removidos) atualizarLista()
  }
  $("almoxarifado").querySelectorAll("label:not(:first-of-type)").forEach(item => item.remove())
  $("almoxarifado").querySelector("input").checked = true
  prepararCatalogo()
  const selecionado = [...$("almoxarifado").querySelectorAll("input")].find(item => item.value === localAtual)
  if (selecionado) selecionado.checked = true
  $("busca").value = buscaAtual
  filtrar()
  const data = new Date(dados.atualizadoEm)
  const quando = Number.isNaN(data.getTime()) ? "data de atualização indisponível" :
    data.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", dateStyle: "short", timeStyle: "short" })
  $("status").hidden = confirmado && !removidos
  $("status").textContent = confirmado
    ? (removidos ? "Itens que deixaram de estar disponíveis foram removidos da sua lista." : "")
    : "Exibindo catálogo salvo, atualizado em " + quando +
      ". A disponibilidade pode ter mudado. Tentaremos atualizar automaticamente."
}

async function atualizarCatalogo() {
  if (atualizandoCatalogo || Date.now() - ultimaTentativa < 15000) return
  atualizandoCatalogo = true
  ultimaTentativa = Date.now()
  try {
    const dados = await consultarCatalogo(API_MATERIAIS, 12000)
    guardarJson(CHAVE_CATALOGO, { ...dados, salvoEm: Date.now() })
    aplicarCatalogo(dados, true)
  } catch {
    if (materiais.length) {
      aplicarCatalogo(ultimoCatalogo, false)
    } else {
      $("status").hidden = false
      $("status").textContent = "Não foi possível carregar o catálogo agora. Tentaremos novamente automaticamente."
    }
  } finally {
    atualizandoCatalogo = false
  }
}

async function carregarCatalogo() {
  const cache = lerJson(CHAVE_CATALOGO)
  let inicial = null
  try {
    if (cache) inicial = { ...cache, materiais: validarCatalogo(cache) }
  } catch { /* Um cache inválido nunca impede o carregamento da cópia pública. */ }
  if (inicial) aplicarCatalogo(inicial, false)
  try {
    // Mesma origem do site. Funciona inclusive no primeiro acesso sem cache local.
    const copia = await consultarCatalogo("data/catalogo.json", 6000)
    if (!inicial || new Date(copia.atualizadoEm) > new Date(inicial.atualizadoEm || 0)) {
      inicial = copia
      guardarJson(CHAVE_CATALOGO, { ...copia, salvoEm: Date.now() })
      aplicarCatalogo(copia, false)
    }
  } catch { /* A API e o cache continuam disponíveis como alternativas. */ }
  await atualizarCatalogo()
}

window.addEventListener("online", () => {
  if (materiais.length) atualizarCatalogo()
  else carregarCatalogo()
})
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "visible") {
    if (materiais.length) atualizarCatalogo()
    else carregarCatalogo()
  }
})
setInterval(() => {
  if (document.visibilityState === "visible") {
    if (materiais.length) atualizarCatalogo()
    else carregarCatalogo()
  }
}, 60000)


function prepararCatalogo() {
  const locais = [...new Set(materiais.map(item => item.almoxarifado))].sort()
  for (const local of locais) {
    const rotulo = document.createElement("label")
    const opcao = document.createElement("input")
    opcao.type = "radio"
    opcao.name = "almoxarifado"
    opcao.value = local
    const nome = document.createElement("span")
    nome.textContent = local.charAt(0) + local.slice(1).toLocaleLowerCase("pt-BR")
    rotulo.append(opcao, nome)
    $("almoxarifado").append(rotulo)
  }
  filtrar()
}

function filtrar() {
  const busca = normalizar($("busca").value)
  const local = $("almoxarifado").querySelector("input:checked").value
  encontrados = materiais.filter(item => {
    if (local && item.almoxarifado !== local) return false
    return !busca || item.busca.includes(busca)
  })
  exibidos = 0
  $("resultados").replaceChildren()
  $("totalResultados").textContent = encontrados.length.toLocaleString("pt-BR") + (encontrados.length === 1 ? " resultado" : " resultados")
  mostrarMais()
}

// Fotos do catálogo local. Só usar códigos com imagem cadastrada.
const fotos = new Set([
  "200000006", "200000015", "200000034", "200000075", "200000112", "200000138",
  "200000149", "200001008", "200001009", "200001010", "200001015", "200001095",
  "200001356", "200001915", "200001916", "200001917", "200001918", "200001920",
  "200001921", "200001922", "200001923", "200001924", "200001925", "200001926",
  "200002055", "200002056", "200002121", "200002131", "200002207", "200002344",
  "200002642", "200002643", "200002709", "200003582", "200003583", "200003585",
  "200003586", "200003589", "200003594", "200003595", "200003611", "200003613",
  "200003618", "200003629", "200003630", "200003631", "200003632", "200003957",
  "200004299", "200004676", "200004951", "200004952", "200004980", "200004981",
  "200005244", "200005321", "200005344", "200005682", "200005757", "200005817",
  "200005818", "200006052", "200006062", "200006090", "200006209", "200006710",
  "200006759", "200006760", "200006761", "200006858", "200007113", "200007186",
  "200007187", "200007198"
])
const extensoes = { "200001010": "jpeg", "200002055": "jpeg" }

// A foto cadastrada pelo código prevalece sobre a ilustração da família.
function preencherFoto(area, item) {
  const referencia = ilustracao(normalizar(item.descricao))
  const original = fotos.has(item.codigo)
  if (!original && !referencia) return

  const foto = document.createElement("img")
  foto.alt = ""
  foto.loading = "lazy"
  foto.decoding = "async"

  function usarIlustracao() {
    if (!referencia) return foto.remove()
    const indice = Number(referencia.slice(1)) - 1
    foto.className = "ilustracao"
    foto.style.left = -(indice % 6) * 100 + "%"
    foto.style.top = -Math.floor(indice / 6) * 100 + "%"
    foto.onerror = () => foto.remove()
    foto.src = "assets/ilustracoes/" + referencia[0] + ".webp"
  }

  if (original) {
    foto.onerror = usarIlustracao
    foto.src = "assets/imagens/" + item.codigo + "." + (extensoes[item.codigo] || "jpg")
  } else {
    usarIlustracao()
  }
  area.append(foto)
}

function mostrarMais() {
  const lote = encontrados.slice(exibidos, exibidos + TAMANHO_PAGINA)
  const fragmento = document.createDocumentFragment()
  for (const item of lote) {
    const card = $("modeloMaterial").content.firstElementChild.cloneNode(true)
    card.querySelector(".codigo").textContent = item.codigo
    card.querySelector("h3").textContent = item.descricao
    card.querySelector(".local").textContent = item.almoxarifado
    card.querySelector(".disponibilidade").textContent = item.disponivel ? "Disponível" : "Indisponível"
    if (!item.disponivel) card.classList.add("indisponivel")
    const botao = card.querySelector("button")
    preencherFoto(card.querySelector(".foto"), item)
    botao.setAttribute("aria-label", "Adicionar " + item.descricao + " · " + item.almoxarifado)
    botao.disabled = !item.disponivel
    botao.addEventListener("click", () => adicionar(item))
    fragmento.append(card)
  }
  $("resultados").append(fragmento)
  exibidos += lote.length
  $("mostrarMais").hidden = exibidos >= encontrados.length
  if (!encontrados.length && materiais.length) {
    $("resultados").textContent = "Nenhum material encontrado para esses filtros."
  }
}

function adicionar(item) {
  const existente = lista.find(outro => chave(outro) === chave(item))
  if (existente) existente.quantidade = Math.min(999, existente.quantidade + 1)
  else lista.push({ codigo: item.codigo, descricao: item.descricao, almoxarifado: item.almoxarifado, disponivel: true, quantidade: 1 })
  atualizarLista()
  abrirLista()
}

function alterarQuantidade(indice, diferenca) {
  const item = lista[indice]
  if (!item) return
  item.quantidade = Math.max(1, Math.min(999, item.quantidade + diferenca))
  atualizarLista()
}

function atualizarLista() {
  guardarJson(CHAVE_LISTA, lista)
  $("contadorLista").textContent = lista.reduce((soma, item) => soma + item.quantidade, 0)
  const area = $("itensLista")
  area.replaceChildren()
  if (!lista.length) {
    const aviso = document.createElement("p")
    aviso.className = "vazia"
    aviso.textContent = "Sua lista está vazia. Busque um material disponível para começar."
    area.append(aviso)
  }
  lista.forEach((item, indice) => {
    const linha = document.createElement("div")
    linha.className = "item-lista"
    const nome = document.createElement("strong")
    nome.textContent = item.descricao
    const detalhe = document.createElement("small")
    detalhe.textContent = item.codigo + " · " + item.almoxarifado
    const controles = document.createElement("div")
    controles.className = "item-controles"
    const quantidade = document.createElement("div")
    quantidade.className = "quantidade"
    const menos = document.createElement("button")
    menos.type = "button"; menos.textContent = "−"; menos.setAttribute("aria-label", "Diminuir quantidade de " + item.descricao)
    menos.disabled = item.quantidade <= 1
    menos.addEventListener("click", () => alterarQuantidade(indice, -1))
    const numero = document.createElement("span")
    numero.textContent = item.quantidade
    const mais = document.createElement("button")
    mais.type = "button"; mais.textContent = "+"; mais.setAttribute("aria-label", "Aumentar quantidade de " + item.descricao)
    mais.disabled = item.quantidade >= 999
    mais.addEventListener("click", () => alterarQuantidade(indice, 1))
    const remover = document.createElement("button")
    remover.type = "button"; remover.className = "remover"; remover.textContent = "Remover"
    remover.addEventListener("click", () => { lista.splice(indice, 1); atualizarLista() })
    quantidade.append(menos, numero, mais)
    controles.append(quantidade, remover)
    const imagem = $("modeloMaterial").content.querySelector(".foto").cloneNode(true)
    preencherFoto(imagem, item)
    const resumo = document.createElement("div")
    resumo.append(nome, detalhe)
    linha.append(imagem, resumo, controles)
    area.append(linha)
  })
  $("enviarWhatsapp").disabled = !lista.length
}

function abrirLista() {
  focoAnterior = document.activeElement
  $("painelLista").hidden = false
  document.body.style.overflow = "hidden"
  $("painelLista").querySelector(".fechar").focus()
}

function fecharLista() {
  $("painelLista").hidden = true
  document.body.style.overflow = ""
  focoAnterior?.focus()
}

function enviar(evento) {
  evento.preventDefault()
  if (!lista.length) return
  const dados = new FormData(evento.currentTarget)
  const linhas = [
    "📦 *SOLICITAÇÃO DE MATERIAL*", "",
    "🎫 *GLPI:* " + String(dados.get("glpi")).trim(), "",
    "👤 *RETIRADA:*", String(dados.get("nome")).trim(),
    "Matrícula: " + String(dados.get("matricula")).trim(), "",
    "📍 *LOCAL:*", String(dados.get("localUso")).trim(), "",
    "🧾 *MATERIAIS:*", ""
  ]
  for (const item of lista) {
    linhas.push("• " + item.quantidade + "x " + item.descricao)
    linhas.push("Código: " + item.codigo)
    linhas.push("Almoxarifado: " + item.almoxarifado, "")
  }
  const aba = window.open("https://wa.me/?text=" + encodeURIComponent(linhas.join("\n")), "_blank")
  if (!aba) {
    alert("O navegador bloqueou a abertura do WhatsApp. Permita pop-ups para este site e tente novamente.")
    return
  }
  try { aba.opener = null } catch { /* O navegador pode restringir o acesso à nova aba. */ }
  lista = []
  atualizarLista()
  evento.currentTarget.reset()
  fecharLista()
}

$("busca").addEventListener("input", () => { clearTimeout(temporizadorBusca); temporizadorBusca = setTimeout(filtrar, 120) })
$("almoxarifado").addEventListener("change", filtrar)
$("mostrarMais").addEventListener("click", mostrarMais)
$("abrirLista").addEventListener("click", abrirLista)
$("painelLista").addEventListener("click", evento => { if (evento.target.hasAttribute("data-fechar")) fecharLista() })
document.addEventListener("keydown", evento => { if (evento.key === "Escape" && !$("painelLista").hidden) fecharLista() })
$("formSolicitacao").addEventListener("submit", enviar)
function aplicarTema(tema) {
  document.body.classList.toggle("tema-escuro", tema === "dark")
  $("alternarTema").textContent = tema === "dark" ? "☀" : "☾"
}
let tema = "light"
try { tema = localStorage.getItem(TEMA_SALVO) || (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light") } catch { /* Modo privado. */ }
aplicarTema(tema)
$("alternarTema").addEventListener("click", () => {
  tema = document.body.classList.contains("tema-escuro") ? "light" : "dark"
  aplicarTema(tema)
  try { localStorage.setItem(TEMA_SALVO, tema) } catch { /* Modo privado. */ }
})
restaurarLista()
carregarCatalogo()

