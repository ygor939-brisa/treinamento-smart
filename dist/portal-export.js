(() => {
  const escapeXml = value => String(value ?? "").replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g,"")
    .replace(/[&<>"']/g,char=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&apos;"})[char]);
  async function excel(rows) {
    const {default:JSZip}=await import("https://cdn.jsdelivr.net/npm/jszip@3.10.1/+esm");
    const zip=new JSZip();
    const main="http://schemas.openxmlformats.org/spreadsheetml/2006/main";
    const rel="http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    const packageRel="http://schemas.openxmlformats.org/package/2006/relationships";
    zip.file("[Content_Types].xml",'<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>');
    zip.file("_rels/.rels",'<Relationships xmlns="'+packageRel+'"><Relationship Id="rId1" Type="'+rel+'/officeDocument" Target="xl/workbook.xml"/></Relationships>');
    zip.file("xl/workbook.xml",'<workbook xmlns="'+main+'" xmlns:r="'+rel+'"><sheets><sheet name="Registros" sheetId="1" r:id="rId1"/></sheets></workbook>');
    zip.file("xl/_rels/workbook.xml.rels",'<Relationships xmlns="'+packageRel+'"><Relationship Id="rId1" Type="'+rel+'/worksheet" Target="worksheets/sheet1.xml"/></Relationships>');
    const cells = rows.map((row,i)=>'<row r="'+(i+1)+'">'+row.map(value=>typeof value==="number"
      ? '<c><v>'+value+'</v></c>' : '<c t="inlineStr"><is><t xml:space="preserve">'+escapeXml(value)+'</t></is></c>').join("")+'</row>').join("");
    zip.file("xl/worksheets/sheet1.xml",'<worksheet xmlns="'+main+'"><sheetData>'+cells+'</sheetData></worksheet>');
    return new Blob([await zip.generateAsync({type:"uint8array"})],{type:"application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"});
  }
  async function pdf(title, [head,...rows]) {
    const {PDFDocument,PageSizes,StandardFonts,rgb}=window.PDFLib;
    const doc=await PDFDocument.create();
    const font=await doc.embedFont(StandardFonts.Helvetica);
    const bold=await doc.embedFont(StandardFonts.HelveticaBold);
    const safe=text=>Array.from(String(text ?? ""),char=>{
      try { font.encodeText(char); return char; } catch { return char==="\n" ? " " : "?"; }
    }).join("");
    let page,y;
    function newPage() {
      page=doc.addPage(PageSizes.A4);
      page.drawText(safe(title),{x:36,y:797,size:20,font:bold,color:rgb(.07,.2,.37)});
      y=763;
    }
    function lines(text,face) {
      let part="";
      for(const char of safe(text)){
        if(face.widthOfTextAtSize(part+char,10)>523){ yieldLine(part,face);part=""; }
        part+=char;
      }
      if(part) yieldLine(part,face);
    }
    function yieldLine(line,face){
      if(y<42)newPage();
      page.drawText(line,{x:36,y,size:10,font:face});
      y-=15;
    }
    newPage();
    if(!rows.length) lines("Nenhum registro encontrado.",font);
    for (const row of rows) {
      if(y<125)newPage();
      row.forEach((value,index)=>{if(value!=="" && value!=null)lines(head[index]+": "+value,index===0?bold:font);});
      y-=12;
    }
    return new Blob([await doc.save()],{type:"application/pdf"});
  }
  window.SmartExport = {
    mount(target,title,readRows) {
      target.replaceChildren();
      for(const format of ["pdf","xlsx"]){
        const button=document.createElement("button");
        button.type="button";
        button.className="ops-secondary";
        button.textContent=format==="pdf"?"Baixar PDF":"Baixar Excel";
        button.onclick=async()=>{
          button.disabled=true;
          try{
            const rows=await readRows();
            const file=format==="pdf"?await pdf(title,rows):await excel(rows);
            const link=document.createElement("a");
            link.href=URL.createObjectURL(file);
            link.download=title.normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/gi,"-").toLowerCase()+"."+format;
            link.click();
            setTimeout(()=>URL.revokeObjectURL(link.href),30000);
          } catch(error){
            console.error(error);
            alert("Não foi possível gerar o arquivo. Tente novamente.");
          } finally { button.disabled=false; }
        };
        target.append(button);
      }
    }
  };
})();
