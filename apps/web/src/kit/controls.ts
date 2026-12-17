export function bindCodeTiles(input: HTMLInputElement, tiles: NodeListOf<HTMLElement>): void {
  const update = () => {
    tiles.forEach((tile, index) => {
      tile.textContent = input.value[index] || " ";
    });
  };
  input.addEventListener("input", update);
  update();
}

export function bindSegments(buttons: NodeListOf<HTMLButtonElement>): void {
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      buttons.forEach((item) => {
        item.setAttribute("aria-pressed", String(item === button));
      });
    });
  });
}

export function bindNumberPad(
  input: HTMLInputElement,
  buttons: NodeListOf<HTMLButtonElement>,
  clear: HTMLButtonElement,
): void {
  buttons.forEach((button) => {
    button.addEventListener("click", () => {
      input.value += button.dataset.digit ?? "";
      input.dispatchEvent(new Event("input", { bubbles: true }));
    });
  });
  clear.addEventListener("click", () => {
    input.value = "";
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

export function showChoiceResult(
  buttons: NodeListOf<HTMLButtonElement>,
  selected: HTMLButtonElement,
  correct: boolean,
): void {
  buttons.forEach((button) => {
    button.classList.remove("correct", "miss");
    button.removeAttribute("aria-pressed");
  });
  selected.classList.add(correct ? "correct" : "miss");
  selected.setAttribute("aria-pressed", "true");
}

export function createNameDie(label: string, onReroll: () => void): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = "btn die";
  button.setAttribute("aria-label", label);
  button.innerHTML =
    '<svg aria-hidden="true" viewBox="0 0 32 32"><rect x="3" y="3" width="26" height="26" rx="6" fill="none" stroke="currentColor" stroke-width="3"/><circle cx="10" cy="10" r="2"/><circle cx="22" cy="10" r="2"/><circle cx="16" cy="16" r="2"/><circle cx="10" cy="22" r="2"/><circle cx="22" cy="22" r="2"/></svg>';
  button.addEventListener("click", onReroll);
  return button;
}
