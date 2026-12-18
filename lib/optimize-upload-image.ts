import sharp from "sharp";
export async function optimizeUploadImage(file: File) {
 const input=Buffer.from(await file.arrayBuffer());
 const image=sharp(input,{limitInputPixels:40000000});
 const meta=await image.metadata();
 if(!["jpeg","png","webp","gif","avif","heif","tiff"].includes(meta.format||"")) throw new Error("Unsupported image format");
 if((meta.pages??1)>1) {
   if(meta.format!=="gif"&&meta.format!=="webp")throw new Error("Unsupported animated image");
   return {bytes:input,ext:meta.format,contentType:"image/"+meta.format};
 }
 const bytes=await image.rotate().resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).webp({quality:82,alphaQuality:100}).toBuffer();
 return {bytes,ext:"webp",contentType:"image/webp"};
}
