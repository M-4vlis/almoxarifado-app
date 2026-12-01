import {loginFirebase, logoutFirebase, observarUsuarioLogado, listarMateriaisVps, salvarSolicitacaoFirebase} from './firebase.js?v=2026-12-01-1';
import {criarUrlWhatsapp} from './whatsapp.js?v=2026-08-31-1';

const content = document.getElementById('content');
const loginPage = document.getElementById('loginPage');
const appPage = document.getElementById('appPage');
const navigation = document.getElementById('navigation');
const loginError = document.getElementById('loginError');
const tour = document.getElementById('tour');
const steps = [
  ['⌕', 'Encontre o material', 'Busque pela descrição ou pelo código e filtre pelo almoxarifado.'],
  ['＋', 'Monte sua lista', 'Adicione materiais e ajuste as quantidades que deseja solicitar.'],
  ['▤', 'Continue pelo WhatsApp', 'Informe o GLPI, o local e os dados de retirada. Confira a mensagem antes de enviar.']
];
let user = null;
let materials = [];
let cart = {};
let view = 'materials';
let tourStep = 0;
let loading = false;
let search = '';
let warehouse = 'CENTRAL';
let catalogError = '';
let dark = localStorage.getItem('theme') === 'dark' || (!localStorage.getItem('theme') && matchMedia('(prefers-color-scheme: dark)').matches);

function escapeHTML(value) {
  return String(value ?? '').replace(/[&<>"']/g, character => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[character]));
}
function roleFull() { return user?.nivelAcesso === 'FULL'; }
function clearSession() { user = null; materials = []; cart = {}; sessionStorage.removeItem('access-v2'); render(); }
function render() {
  document.body.classList.toggle('dark', dark);
  document.getElementById('theme').textContent = dark ? '☀' : '☾';
  loginPage.classList.toggle('hidden', !!user);
  appPage.classList.toggle('hidden', !user);
  navigation.classList.toggle('hidden', !user);
  if (!user) return;
  document.querySelectorAll('[data-view]').forEach(button => button.classList.toggle('active', button.dataset.view === view));
  const count = Object.keys(cart).length;
  document.getElementById('cartCount').textContent = count;
  document.getElementById('cartCount').classList.toggle('hidden', count === 0);
  if (view === 'materials') renderMaterials();
  if (view === 'cart') renderCart();
  if (view === 'profile') renderProfile();
}
async function loadMaterials() {
  if (!user) return;
  loading = true; catalogError = ''; render();
  try {
    // The API verifies the Firebase token. The admin route is required for stock quantities.
    const result = await listarMateriaisVps(roleFull());
    if (!Array.isArray(result)) throw new Error('Resposta inválida da base de materiais.');
    if (!user) return;
    materials = result.filter(item => item.ativo !== false);
    if (!roleFull()) materials = materials.map(({estoque, estoqueDisponivel, quantidadeReservada, estoqueTotal, ...item}) => item);
    if (!materials.length) catalogError = 'A base de materiais está vazia.';
  } catch (error) {
    materials = [];
    catalogError = 'Não foi possível consultar a base de materiais. Tente novamente.';
    console.error('Falha na consulta de materiais:', error);
  } finally { loading = false; if (user) render(); }
}
function renderMaterials() {
  const options = ['CENTRAL','SUB','BENFICA'];
  content.innerHTML = `<p class="eyebrow">CATÁLOGO DE MATERIAIS</p><h1>O que você precisa?</h1><p class="lead">Encontre o material e adicione à sua lista.</p><input id="search" class="search" type="search" aria-label="Buscar materiais" placeholder="Buscar descrição ou código" value="${escapeHTML(search)}"><label for="warehouse">Almoxarifado</label><select id="warehouse">${options.map(option => `<option ${warehouse === option ? 'selected' : ''}>${option}</option>`).join('')}</select><div id="results" aria-live="polite"></div>`;
  document.getElementById('search').oninput = event => {search = event.target.value; renderResults();};
  document.getElementById('warehouse').onchange = event => {warehouse = event.target.value; renderResults();};
  renderResults();
}
function renderResults() {
  const target = document.getElementById('results');
  if (loading) {target.innerHTML = '<p class="loading">Consultando a base de materiais…</p>';return;}
  if (catalogError) {target.innerHTML = `<p class="error">${escapeHTML(catalogError)}</p><button class="secondary" id="retry">Tentar novamente</button>`;document.getElementById('retry').onclick = loadMaterials;return;}
  const query = search.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().trim();
  const filtered = materials.filter(item => String(item.almoxarifado || '').toUpperCase() === warehouse && (item.codigo + ' ' + item.descricao).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().includes(query)).slice(0,80);
  target.innerHTML = `<p class="result-count">${filtered.length}${filtered.length === 80 ? '+' : ''} materiais encontrados</p>${filtered.map(item => `<article class="material"><p class="code">${escapeHTML(item.codigo)}</p><h3>${escapeHTML(item.descricao)}</h3>${roleFull() && item.temDetalhesEstoqueAdmin === true ? `<p class="stock">Disponível: ${escapeHTML(item.estoqueDisponivel)}</p>` : ''}<div class="row"><span class="tag">${escapeHTML(item.almoxarifado)}</span><button class="add" data-add="${escapeHTML(item.codigo)}">＋ Adicionar</button></div></article>`).join('')}${!filtered.length ? '<p class="empty">Nenhum material encontrado para esta busca.</p>' : ''}`;
  target.querySelectorAll('[data-add]').forEach(button => button.onclick = () => {
    const item = filtered.find(material => String(material.codigo) === button.dataset.add);
    const key = `${item.almoxarifado}:${item.codigo}`;
    cart[key] = {...item, quantidade: (cart[key]?.quantidade || 0) + 1};
    render();
  });
}
function renderCart() {
  const items = Object.entries(cart);
  content.innerHTML = `<p class="eyebrow">SUA SOLICITAÇÃO</p><h1>Minha lista</h1><p class="lead">Confira os materiais e as quantidades solicitadas.</p><div style="height:22px"></div>${items.map(([key,item],index) => `<article class="material"><p class="code">${escapeHTML(item.codigo)} · ${escapeHTML(item.almoxarifado)}</p><h3>${escapeHTML(item.descricao)}</h3><div class="quantity"><button data-minus="${index}" aria-label="Diminuir ${escapeHTML(item.descricao)}">−</button><strong>${item.quantidade}</strong><button data-plus="${index}" aria-label="Aumentar ${escapeHTML(item.descricao)}">+</button><button class="remove" data-remove="${index}">Remover</button></div></article>`).join('')}${items.length ? `<div class="summary">${items.length} materiais diferentes</div><button class="primary" id="checkout">Continuar solicitação</button>` : '<p class="empty">Sua lista está vazia.</p>'}<button class="secondary" id="browse">Consultar materiais</button>`;
  for (const operation of ['minus','plus','remove']) content.querySelectorAll(`[data-${operation}]`).forEach(button => button.onclick = () => {
    const key = items[Number(button.dataset[operation])][0];
    if (operation === 'plus') cart[key].quantidade++;
    if (operation === 'minus') cart[key].quantidade--;
    if (operation === 'remove' || cart[key].quantidade < 1) delete cart[key];
    render();
  });
  document.getElementById('browse').onclick = () => {view='materials';render();};
  if (items.length) document.getElementById('checkout').onclick = renderCheckout;
}
function renderCheckout() {
  content.innerHTML = `<button class="text-button" id="back">Voltar à lista</button><h1>Finalizar solicitação</h1><p class="lead">Informe os dados para preparar a mensagem.</p><form id="request"><label for="glpi">Chamado GLPI</label><input id="glpi" required inputmode="numeric"><label for="place">Local de utilização</label><input id="place" required><label for="pickup">Responsável pela retirada</label><input id="pickup" required><label for="pickupId">Matrícula de quem retira</label><input id="pickupId" inputmode="numeric" required><p class="error" id="requestError" role="alert"></p><div class="notice">Após registrar a solicitação, o WhatsApp abrirá com a mensagem pronta. Confira e envie.</div><button class="whatsapp" type="submit">Continuar no WhatsApp</button></form>`;
  document.getElementById('back').onclick = renderCart;
  document.getElementById('request').onsubmit = async event => {
    event.preventDefault();
    const button = event.target.querySelector('button[type=submit]');button.disabled=true;
    const data = {glpi:document.getElementById('glpi').value.trim(),localUso:document.getElementById('place').value.trim(),nomeRetirada:document.getElementById('pickup').value.trim(),matriculaRetirada:document.getElementById('pickupId').value.trim(),usuarioUid:user.uid,usuarioNome:user.nome,usuarioMatricula:user.matricula,usuarioPerfil:user.perfil,usuarioSolicitante:{uid:user.uid,nome:user.nome,matricula:user.matricula,perfil:user.perfil},itens:Object.values(cart).map(({codigo,descricao,almoxarifado,quantidade,valorUnitario,valorUnitarioNumero})=>({codigo,descricao,almoxarifado,quantidade,valorUnitario,valorUnitarioNumero})),origem:'app_web_github_pages',statusAtendimento:'aguardando_requisicao',numeroRequisicao:'',requisicoesVinculadas:[],dataLocal:new Date().toLocaleString('pt-BR')};
    try {
      const id = await salvarSolicitacaoFirebase(data);
      const url = criarUrlWhatsapp(data,id,data.itens);
      cart={};render();
      window.location.assign(url);
    } catch(error) {document.getElementById('requestError').textContent='Não foi possível registrar a solicitação. Confira sua conexão e tente novamente.';button.disabled=false;console.error(error);}
  };
}
function renderProfile() {
  content.innerHTML = `<div class="profile-avatar">${escapeHTML(user.nome.slice(0,1).toUpperCase())}</div><h1>${escapeHTML(user.nome)}</h1><p class="lead">Matrícula ${escapeHTML(user.matricula)}</p><div class="summary"><p>Nível de acesso</p><strong>${roleFull()?'FULL':'PADRÃO'}</strong></div><button class="secondary" id="showTour">Ver orientação de uso</button><button class="secondary" id="logout">Sair da conta</button>`;
  document.getElementById('showTour').onclick = () => {tourStep=0;showTour();};
  document.getElementById('logout').onclick = async () => {await logoutFirebase();clearSession();};
}
function showTour() {
  const [icon,title,description] = steps[tourStep];
  document.getElementById('tourIcon').textContent=icon;
  document.getElementById('tourTitle').textContent=title;
  document.getElementById('tourText').textContent=description;
  document.getElementById('tourCount').textContent=`Primeiro acesso · ${tourStep+1} de ${steps.length}`;
  document.getElementById('tourDots').innerHTML=steps.map((_,i)=>`<i class="${i===tourStep?'active':''}"></i>`).join('');
  document.getElementById('tourNext').textContent=tourStep===steps.length-1?'Começar a consultar':'Próximo';
  tour.classList.remove('hidden');document.getElementById('tourNext').focus();
}
function finishTour() {tour.classList.add('hidden');if(user)localStorage.setItem(`tour-v2:${user.uid}`,'done');}
document.getElementById('tourSkip').onclick=finishTour;
document.getElementById('tourNext').onclick=()=>{if(++tourStep>=steps.length)finishTour();else showTour();};
document.getElementById('theme').onclick=()=>{dark=!dark;localStorage.setItem('theme',dark?'dark':'light');render();};
navigation.querySelectorAll('[data-view]').forEach(button=>button.onclick=()=>{view=button.dataset.view;render();});
document.getElementById('loginForm').onsubmit=async event=>{
  event.preventDefault();loginError.textContent='';const button=event.target.querySelector('button');button.disabled=true;
  try {
    const result=await loginFirebase(document.getElementById('registration').value.trim(),document.getElementById('password').value.trim());
    user=result;sessionStorage.setItem('access-v2',result.uid);document.getElementById('password').value='';render();await loadMaterials();
    if(localStorage.getItem(`tour-v2:${result.uid}`)!=='done'){tourStep=0;showTour();}
  } catch(error){loginError.textContent='Matrícula ou senha inválida, ou cadastro ainda não habilitado.';console.error(error);}
  finally{button.disabled=false;}
};
// A new app release invalidates saved sessions. Authentication is checked against Firestore on reload.
if(!sessionStorage.getItem('access-v2')) await logoutFirebase();
observarUsuarioLogado(async result=>{
  if(!result || result.uid!==sessionStorage.getItem('access-v2')){if(user)clearSession();return;}
  if(user?.uid!==result.uid){user=result;render();await loadMaterials();}
});
render();
