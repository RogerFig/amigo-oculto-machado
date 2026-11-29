const tabelaLista = document.querySelector("#lista-pessoas tbody");
const statusLista = document.querySelector("#listStatus");

async function consultaPessoas() {
  statusLista.textContent = "Carregando participantes...";
  try {
    const retorno = await window.apiFetch(`${domain}`);
    if (!retorno.ok) throw new Error("Falha ao carregar participantes.");
    const pessoas = await retorno.json();
    preencheTabela(pessoas);
    statusLista.textContent = pessoas.length ? "" : "Nenhum participante cadastrado.";
  } catch (error) {
    tabelaLista.replaceChildren();
    statusLista.textContent = "Não foi possível carregar participantes. Verifique a conexão e recarregue a página.";
    throw error;
  }
}

function preencheTabela(pessoas) {
  tabelaLista.replaceChildren();
  pessoas.forEach((pessoa) => {
    const row = document.createElement("tr");
    row.setAttribute("role", "row");
    const heading = document.createElement("th");
    heading.scope = "row";
    const select = document.createElement("input");
    select.type = "checkbox";
    select.className = "form-check-input me-1 participant-select";
    select.value = pessoa.id;
    select.setAttribute("aria-label", `Selecionar ${pessoa.nome_completo} (#${pessoa.id})`);
    heading.append(select, document.createTextNode(String(pessoa.id)));
    const actions = document.createElement("td");
    actions.className = "participant-actions text-nowrap";
    const edit = document.createElement("i");
    edit.className = "fas fa-edit fa-lg botao-editar";
    edit.style.marginRight = "4px";
    edit.id = `btnEdt_${pessoa.id}`;
    edit.setAttribute("data-bs-toggle", "modal");
    edit.setAttribute("data-bs-target", "#staticBackdrop");
    const remove = document.createElement("i");
    remove.className = "fas fa-trash-alt fa-lg botao-excluir";
    remove.style.marginLeft = "4px";
    remove.id = `btnDel_${pessoa.id}`;
    actions.append(edit, remove);
    row.append(heading);
    const fields = [
      ["Nome", pessoa.nome_completo],
      ["Nick", pessoa.nick],
      ["Escolheu", pessoa.escolheu],
      ["Escolhido", pessoa.escolhido],
      ["Data", pessoa.data],
    ];
    for (const [label, value] of fields) {
      const cell = document.createElement("td");
      cell.setAttribute("data-label", label);
      if (label === "Nome") cell.className = "participant-name";
      cell.textContent = value == null ? "" : String(value);
      row.append(cell);
    }
    row.append(actions);
    tabelaLista.append(row);
  });
}

consultaPessoas().catch(() => {});
