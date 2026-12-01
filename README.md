# Rifa escolar

Aplicación web estática, responsive y sin backend para consultar ganadores de una rifa escolar usando resultados oficiales de Lotería Nacional.

La identidad visual utiliza el escudo oficial del Liceo Carl Ransom Rogers y recursos gráficos del sitio institucional.

## Uso local

Abre `index.html` directamente en un navegador moderno. No requiere instalación ni dependencias.

## Contraseña inicial

La primera contraseña de administración es `RifaLCRR1972`. Puede cambiarse desde **Administración > Configuración**.

Esta protección evita cambios accidentales, pero no constituye seguridad criptográfica ni protección de datos personales.

## Datos

Los datos se guardan en `localStorage` del navegador. Exporta un respaldo JSON desde la administración antes de cambiar de equipo o limpiar datos del navegador.

## Administración de la rifa

Los números de los boletos se capturan, consultan e importan como cinco cifras; conserva los ceros iniciales (por ejemplo, `00123`). La importación CSV reconoce encabezados en español o inglés, columnas reordenadas, comas o punto y coma, y archivos UTF-8 o comunes de Excel. También conserva las columnas opcionales de fecha de pago y quién recibió el pago, incluidas las cabeceras `fehca de pago` y `quien recibio`.

En **Administración > Configuración** puedes indicar la fecha y los requisitos de entrega, avisos y restricciones. El botón **Imprimir expediente / Guardar como PDF** genera la relación de ganadores y participantes, las condiciones y una constancia individual de recepción con espacios para firmas.

## Despliegue

Esta carpeta puede desplegarse directamente en Netlify o Vercel como sitio estático.
