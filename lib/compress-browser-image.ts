export async function compressBrowserImage(file: File, maxWidth=1600, maxHeight=1600, quality=0.82): Promise<File> {
 if (!file.type.startsWith("image/") || file.type==="image/gif") return file;
 const bitmap=await createImageBitmap(file);
 try {
 const scale=Math.min(1,maxWidth/bitmap.width,maxHeight/bitmap.height);
 const canvas=document.createElement("canvas");
 canvas.width=Math.max(1,Math.round(bitmap.width*scale));
 canvas.height=Math.max(1,Math.round(bitmap.height*scale));
 const ctx=canvas.getContext("2d");
 if(!ctx)throw Error("Image processing unavailable");
 ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);
 const blob=await new Promise<Blob>((resolve,reject)=>canvas.toBlob(b=>b&&b.type==="image/webp"?resolve(b):reject(Error("WebP conversion failed")),"image/webp",quality));
 return new File([blob],file.name.replace(/\.[^.]+$/,"")+".webp",{type:"image/webp"});
 }finally{bitmap.close();}
}
