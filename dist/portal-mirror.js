(() => {
  const viewer = document.querySelector("#mirrorViewer");
  const title = viewer.querySelector("h2");
  const image = viewer.querySelector(".mirror-document");
  const scrollArea = viewer.querySelector(".mirror-scroll");
  const status = viewer.querySelector(".mirror-status");
  let activeGuide;
  let zoom = 100;

  function setZoom(value) {
    zoom = Math.max(100, Math.min(250, value));
    image.style.width = `${zoom}%`;
    viewer.querySelector("[data-zoom-out]").disabled = zoom === 100;
    viewer.querySelector("[data-zoom-in]").disabled = zoom === 250;
  }

  async function buildMirrorPdf(guide) {
    const response = await fetch(`assets/portal-guides/${guide.id}.png`);
    if (!response.ok) throw new Error("Manual indisponível");
    const bytes = new Uint8Array(await response.arrayBuffer());
    const pdf = await PDFLib.PDFDocument.create();
    pdf.setTitle(`Manual de espelhamento - ${guide.name}`);
    const illustration = bytes[0] === 0xff && bytes[1] === 0xd8
      ? await pdf.embedJpg(bytes)
      : await pdf.embedPng(bytes);
    const page = pdf.addPage(PDFLib.PageSizes.A4);
    const { width, height } = page.getSize();
    const size = illustration.scaleToFit(width - 32, height - 32);
    page.drawImage(illustration, {
      ...size,
      x: (width - size.width) / 2,
      y: (height - size.height) / 2
    });
    return pdf.save();
  }

  async function download(guide, button, feedback) {
    button.disabled = true;
    feedback.textContent = "Preparando PDF…";
    try {
      const bytes = await buildMirrorPdf(guide);
      const url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
      const link = document.createElement("a");
      link.href = url;
      link.download = `manual-espelhamento-${guide.id}.pdf`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      feedback.textContent = "";
    } catch (error) {
      console.error("Erro ao gerar PDF de espelhamento", error);
      feedback.textContent = "Não foi possível gerar o PDF. Tente novamente.";
    } finally {
      button.disabled = false;
    }
  }

  for (const card of document.querySelectorAll(".mirror-card")) {
    const guide = { id: card.dataset.guide, name: card.querySelector("h2").textContent };
    card.querySelector("[data-mirror-open]").addEventListener("click", () => {
      activeGuide = guide;
      title.textContent = `Espelhamento · ${guide.name}`;
      image.alt = `Passo a passo de espelhamento ${guide.name}`;
      image.src = `assets/portal-guides/${guide.id}.png`;
      status.textContent = "";
      setZoom(100);
      viewer.showModal();
      scrollArea.scrollTo(0, 0);
    });
    const button = card.querySelector("[data-mirror-pdf]");
    button.addEventListener("click", () => download(guide, button, card.querySelector(".mirror-status")));
  }

  const viewerPdf = viewer.querySelector("[data-mirror-pdf]");
  viewerPdf.addEventListener("click", () => download(activeGuide, viewerPdf, status));
  viewer.querySelector("[data-zoom-in]").addEventListener("click", () => setZoom(zoom + 25));
  viewer.querySelector("[data-zoom-out]").addEventListener("click", () => setZoom(zoom - 25));
  viewer.querySelector("[data-mirror-close]").addEventListener("click", () => viewer.close());
  image.addEventListener("error", () => {
    status.textContent = "Não foi possível carregar o manual.";
  });
  window.addEventListener("hashchange", () => { if (viewer.open) viewer.close(); });
})();
