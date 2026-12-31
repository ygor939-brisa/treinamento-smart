(() => {
  const types={image:/^image\/(png|jpeg|webp)$/,gif:/^image\/gif$/};
  const read=file=>new Promise((resolve,reject)=>{
    const reader=new FileReader();
    reader.onload=()=>resolve(reader.result);
    reader.onerror=()=>reject(new Error("Não foi possível ler a imagem."));
    reader.readAsDataURL(file);
  });
  window.SmartAttachments={
    safe(value) {return typeof value==="string" && /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/]+=*$/.test(value);},
    async load(file,kind="image",limit=2000000) {
      if(!file || !types[kind]?.test(file.type) || !file.size || file.size>limit) throw new Error("Selecione uma imagem compatível de até "+Math.floor(limit/1000)+" KB.");
      return read(file);
    },
    paste(event,apply) {
      const file=[...(event.clipboardData?.items || [])].find(item=>item.kind==="file" && item.type.startsWith("image/"))?.getAsFile();
      if(file){event.preventDefault();apply(file);}
      return Boolean(file);
    },
    async readText(image) {
      const {createWorker}=await import("https://cdn.jsdelivr.net/npm/tesseract.js@5.1.1/+esm");
      const worker=await createWorker("por");
      try {return (await worker.recognize(image)).data.text.trim().slice(0,3500);}
      finally {await worker.terminate();}
    },
    sticker(mark) {
      const canvas=document.createElement("canvas");
      canvas.width=canvas.height=128;
      const context=canvas.getContext("2d");
      context.font="88px 'Segoe UI Emoji', sans-serif";
      context.textAlign="center";
      context.textBaseline="middle";
      context.fillText(mark,64,68);
      return canvas.toDataURL("image/png");
    }
  };
})();
