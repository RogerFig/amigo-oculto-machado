const rosterEndpoint = `${window.apiDomain}/participantes/lote`;
const editor = document.querySelector("#rosterEditor");
const editorForm = document.querySelector("#rosterEditorForm");
const editorText = document.querySelector("#rosterText");
const editorStatus = document.querySelector("#rosterEditorStatus");
const saveRosterButton = document.querySelector("#saveRoster");
const exportDialog = document.querySelector("#namesExport");
const exportText = document.querySelector("#exportedNames");
const exportStatus = document.querySelector("#namesExportStatus");
const copyNamesButton = document.querySelector("#copyNames");
const downloadNamesButton = document.querySelector("#downloadNames");
const rosterStatus = document.querySelector("#rosterActionStatus");
const selectAllParticipants = document.querySelector("#selectAllParticipants");
const removeSelectedButton = document.querySelector("#removeSelectedParticipants");

let editorSnapshot;
let editorLoad;
let exportLoad;
let savingRoster = false;
let removingSelected = false;

const rosterEscapes = { "\\": "\\", "|": "|", "[": "[", n: "\n", r: "\r" };

function escapeRosterField(value) {
  return value.replace(/[\\|[\n\r]/g, (character) => {
    if (character === "\n") return "\\n";
    if (character === "\r") return "\\r";
    return "\\" + character;
  });
}

function formatRoster(people) {
  return people.map(({ id, nome_completo, nick }) => {
    const name = escapeRosterField(nome_completo ?? "");
    const nickname = nick?.trim() ? ` | ${escapeRosterField(nick)}` : "";
    return `- [${id}] ${name}${nickname}`;
  }).join("\n");
}

function parseRoster(text) {
  const participants = [];
  const ids = new Set();
  for (const [index, input] of text.split(/\r\n?|\n/).entries()) {
    let line = input.trim().replace(/^-\s+/, "");
    if (!line) continue;

    const idPrefix = line.match(/^\[(\d+)\](?:\s+|$)/);
    let id;
    if (idPrefix) {
      id = Number(idPrefix[1]);
      if (!Number.isSafeInteger(id) || id <= 0 || ids.has(id)) {
        throw new Error(`Linha ${index + 1}: número de cadastro inválido ou repetido.`);
      }
      ids.add(id);
      line = line.slice(idPrefix[0].length);
    }

    const fields = line.match(/^((?:\\.|[^\\|])*)(?:\|((?:\\.|[^\\|])*))?$/);
    const unescape = (value) => value?.trim().replace(/\\([\\|[nr])/g, (_, key) => rosterEscapes[key]);
    const name = unescape(fields?.[1]);
    const nickname = unescape(fields?.[2]);
    if (!name?.trim() || name.length > 255 || (nickname !== undefined && (!nickname.trim() || nickname.length > 255))) {
      throw new Error(`Linha ${index + 1}: confira o formato Nome | Apelido (até 255 caracteres por campo).`);
    }
    participants.push({ id, nome_completo: name, nick: nickname });
  }
  return { participants, ids };
}

async function requestRoster(options, fallback) {
  const response = await window.apiFetch(rosterEndpoint, options);
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.mensagem || fallback);
  return body;
}

document.querySelectorAll("[data-close-participant-dialog]").forEach((button) => {
  button.addEventListener("click", () => {
    const dialog = button.closest("dialog");
    if (dialog !== editor || !savingRoster) dialog.close();
  });
});

editor.addEventListener("cancel", (event) => {
  if (savingRoster) event.preventDefault();
});
editor.addEventListener("close", () => {
  if (!editor.open) editorLoad?.abort();
});
exportDialog.addEventListener("close", () => {
  if (!exportDialog.open) exportLoad?.abort();
});

document.querySelector("#openRosterEditor").addEventListener("click", async () => {
  editorLoad?.abort();
  editorLoad = new AbortController();
  const { signal } = editorLoad;
  editorSnapshot = null;
  editorText.value = "";
  editorText.disabled = true;
  saveRosterButton.disabled = true;
  editorStatus.textContent = "Carregando participantes...";
  editor.showModal();
  try {
    const snapshot = await requestRoster({ signal }, "Não foi possível carregar a lista.");
    if (signal.aborted) return;
    editorSnapshot = snapshot;
    editorText.value = formatRoster(snapshot.participantes);
    editorText.disabled = false;
    saveRosterButton.disabled = false;
    editorStatus.textContent = "";
    editorText.focus();
  } catch (error) {
    if (!signal.aborted) editorStatus.textContent = error.message;
  }
});

editorForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!editorSnapshot || savingRoster) return;

  try {
    const { participants, ids } = parseRoster(editorText.value);
    const removed = editorSnapshot.participantes.filter(({ id }) => !ids.has(id));
    if (removed.length && !confirm(`Salvar a lista e excluir ${removed.length} participante(s) e suas restrições?`)) return;

    savingRoster = true;
    editorText.disabled = true;
    saveRosterButton.disabled = true;
    editorStatus.textContent = "Salvando...";
    const result = await requestRoster({
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ participantes: participants, revisao: editorSnapshot.revisao }),
    }, "Não foi possível salvar a lista.");
    editor.close();
    rosterStatus.textContent = `Lista salva: ${result.adicionados} adicionado(s), ${result.editados} editado(s), ${result.removidos} removido(s).`;
    await consultaPessoas().catch(() => {});
  } catch (error) {
    editorStatus.textContent = error.message;
  } finally {
    savingRoster = false;
    editorText.disabled = false;
    saveRosterButton.disabled = false;
  }
});

document.querySelector("#openNamesExport").addEventListener("click", async () => {
  exportLoad?.abort();
  exportLoad = new AbortController();
  const { signal } = exportLoad;
  exportText.value = "";
  copyNamesButton.disabled = true;
  downloadNamesButton.disabled = true;
  exportStatus.textContent = "Carregando nomes...";
  exportDialog.showModal();
  try {
    const { participantes } = await requestRoster({ signal }, "Não foi possível carregar os nomes.");
    if (signal.aborted) return;
    exportText.value = participantes
      .map(({ nome_completo }) => nome_completo?.replace(/[\r\n]+/g, " ").trim())
      .filter(Boolean).join("\n");
    copyNamesButton.disabled = !exportText.value;
    downloadNamesButton.disabled = !exportText.value;
    exportStatus.textContent = exportText.value ? "" : "Nenhum nome para exportar.";
  } catch (error) {
    if (!signal.aborted) exportStatus.textContent = error.message;
  }
});

copyNamesButton.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(exportText.value);
    exportStatus.textContent = "Nomes copiados.";
  } catch {
    exportText.focus();
    exportText.select();
    exportStatus.textContent = "Texto selecionado. Use a opção de copiar do seu dispositivo.";
  }
});

downloadNamesButton.addEventListener("click", () => {
  const file = URL.createObjectURL(new Blob([exportText.value + "\n"], { type: "text/plain;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = file;
  link.download = "participantes.txt";
  link.click();
  setTimeout(() => URL.revokeObjectURL(file), 1000);
});

function participantCheckboxes() {
  return Array.from(tabelaLista.querySelectorAll(".participant-select"));
}

function updateParticipantSelection() {
  const boxes = participantCheckboxes();
  const checked = boxes.filter((box) => box.checked).length;
  selectAllParticipants.disabled = removingSelected || !boxes.length;
  selectAllParticipants.checked = checked > 0 && checked === boxes.length;
  selectAllParticipants.indeterminate = checked > 0 && checked < boxes.length;
  removeSelectedButton.disabled = removingSelected || !checked;
  removeSelectedButton.textContent = checked ? `Excluir selecionados (${checked})` : "Excluir selecionados";
}

new MutationObserver(updateParticipantSelection).observe(tabelaLista, { childList: true });
tabelaLista.addEventListener("change", updateParticipantSelection);
selectAllParticipants.addEventListener("change", () => {
  for (const box of participantCheckboxes()) box.checked = selectAllParticipants.checked;
  updateParticipantSelection();
});

removeSelectedButton.addEventListener("click", async () => {
  const boxes = participantCheckboxes();
  const ids = boxes.filter((box) => box.checked).map((box) => Number(box.value));
  if (removingSelected || !ids.length || !confirm(`Excluir ${ids.length} participante(s) e suas restrições?`)) return;

  removingSelected = true;
  for (const box of boxes) box.disabled = true;
  updateParticipantSelection();
  rosterStatus.textContent = "Excluindo participantes...";
  try {
    const { removidos } = await requestRoster({
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    }, "Não foi possível excluir os participantes selecionados.");
    rosterStatus.textContent = `${removidos} participante(s) excluído(s).`;
    await consultaPessoas().catch(() => {});
  } catch (error) {
    rosterStatus.textContent = error.message;
  } finally {
    removingSelected = false;
    for (const box of boxes) box.disabled = false;
    updateParticipantSelection();
  }
});

updateParticipantSelection();
