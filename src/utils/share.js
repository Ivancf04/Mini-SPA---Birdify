export const compartirFicha = async (titulo, texto, url) => {
  const datos = { title: titulo, text: texto, url };
  const canNativeShare =
    typeof navigator !== "undefined" &&
    typeof navigator.share === "function" &&
    (typeof navigator.canShare !== "function" || navigator.canShare(datos));

  if (canNativeShare) {
    try {
      await navigator.share(datos);
      console.log("Contenido compartido exitosamente");
    } catch (error) {
      if (error.name === "AbortError") {
        console.log("El usuario canceló el menú de compartir");
      } else {
        copiarAlPortapapeles(url);
      }
    }
  } else {
    copiarAlPortapapeles(url);
  }
};

const copiarAlPortapapeles = (texto) => {
  if (typeof navigator === "undefined" || !navigator.clipboard?.writeText) {
    alert(`Copia este enlace: ${texto}`);
    return;
  }
  navigator.clipboard
    .writeText(texto)
    .then(() => alert("Enlace copiado al portapapeles."))
    .catch(() => alert("No se pudo copiar el enlace."));
};
