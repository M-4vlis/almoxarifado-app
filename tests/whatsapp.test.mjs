import assert from "node:assert/strict"
import { readFile } from "node:fs/promises"
import test from "node:test"

const codigoModulo =
    await readFile(
        new URL("../assets/whatsapp.js", import.meta.url),
        "utf8"
    )

const codigoAplicacao =
    await readFile(
        new URL("../assets/app.js", import.meta.url),
        "utf8"
    )

const moduloWhatsapp =
    await import(
        `data:text/javascript;base64,${Buffer.from(codigoModulo).toString("base64")}`
    )

const dadosSolicitacao = {
    glpi: "123456",
    nomeRetirada: "Usuário de Teste",
    matriculaRetirada: "9999",
    localUso: "Prédio das Procuradorias"
}

const itens = [
    {
        quantidade: 2,
        descricao: "Papel A4",
        codigo: "MAT-001",
        almoxarifado: "CENTRAL"
    },
    {
        quantidade: 1,
        descricao: "Caneta azul",
        codigo: "MAT-002",
        almoxarifado: "BENFICA"
    }
]

test("gera a mensagem completa usando a solicitação já salva", () => {

    const mensagem =
        moduloWhatsapp.gerarMensagemWhatsapp(
            dadosSolicitacao,
            "solicitacao-existente",
            itens
        )

    assert.match(mensagem, /ID INTERNO:\* solicitacao-existente/)
    assert.match(mensagem, /GLPI:\* 123456/)
    assert.match(mensagem, /2x Papel A4/)
    assert.match(mensagem, /Almoxarifado: CENTRAL/)
    assert.match(mensagem, /1x Caneta azul/)
    assert.match(mensagem, /Almoxarifado: BENFICA/)

})

test("cria uma URL do WhatsApp que preserva todo o conteúdo", () => {

    const url =
        moduloWhatsapp.criarUrlWhatsapp(
            dadosSolicitacao,
            "solicitacao-existente",
            itens
        )

    assert.ok(url.startsWith("https://wa.me/?text="))

    const mensagemDecodificada =
        decodeURIComponent(
            url.replace("https://wa.me/?text=", "")
        )

    assert.equal(
        mensagemDecodificada,
        moduloWhatsapp.gerarMensagemWhatsapp(
            dadosSolicitacao,
            "solicitacao-existente",
            itens
        )
    )

})

test("o envio grava antes de abrir o WhatsApp e usa o ID gravado", () => {
    const envio = codigoAplicacao.match(/document.getElementById\('request'\).onsubmit[\s\S]*?function renderProfile/)?.[0] || ""
    assert.notEqual(envio, "")
    assert.match(envio, /await salvarSolicitacaoFirebase\(data\)/)
    assert.match(envio, /criarUrlWhatsapp\(data,id,data.itens\)/)
    assert.ok(envio.indexOf('await salvarSolicitacaoFirebase(data)') < envio.indexOf('window.location.assign(url)'))
    assert.ok(envio.indexOf('cart={};') < envio.indexOf('window.location.assign(url)'))
})
