# Rifa escolar

Aplicación web en español para consultar los resultados publicados de una rifa y administrar sus datos desde varios dispositivos. El sitio requiere Netlify Functions y Netlify Blobs para sincronizar la información; abrir `index.html` directamente solo permite consultar los archivos estáticos y no habilita la red administrativa.

## Configuración de Netlify

1. Instala dependencias con `npm ci`.
2. Despliega este repositorio en Netlify con las funciones de `netlify/functions` habilitadas.
3. En **Site configuration > Environment variables**, crea `RIFA_ADMIN_PASSWORD` y `RIFA_SESSION_SECRET`, disponibles para Functions en producción. La primera es la contraseña que compartirán los administradores; la segunda debe ser un secreto aleatorio largo y privado. No incluyas sus valores en Git ni en el sitio web.
4. Vuelve a desplegar después de agregar o modificar variables de entorno.

La aplicación utiliza una sesión firmada por el servidor y una cookie `HttpOnly`; la contraseña nunca se guarda en el navegador. Las sesiones duran ocho horas.

## Datos compartidos y privacidad

Netlify Blobs conserva el estado completo de la rifa. Los administradores autenticados pueden consultar y editar todos los boletos, titulares, teléfonos, fechas de pago, responsables de cobro, resultados, ganadores y configuración. La consulta pública recibe únicamente los campos necesarios para identificar boletos y mostrar premios; no recibe datos personales.

El primer administrador que tenga el respaldo completo debe iniciar sesión en **Administración** y pulsar el botón superior **Iniciar base compartida**. Es una acción explícita que publica el estado local inicial; no se hace automáticamente. Después, los administradores de otros dispositivos iniciarán sesión con la misma contraseña y verán la información compartida.

El botón **Guardar cambios**, en la parte superior de Administración, guarda y comparte los datos del apartado abierto. Los cambios se guardan en la base remota antes de mostrarse como guardados. La aplicación revisa automáticamente si hay actualizaciones y las carga en los demás dispositivos; muestra un aviso breve al actualizar. Si se está editando un formulario, espera para no borrar lo capturado. Si dos personas guardan a la vez, protege la versión más reciente y ofrece cargarla antes de volver a editar.

No se deben incluir datos de personas que no deban ser accesibles a todos los administradores que comparten la contraseña. Antes de borrar datos locales o cambiar de dispositivo, exporta un respaldo desde el panel.

## Administración de la rifa

En Administración, los números A/B de los boletos y los resultados oficiales se manejan como cadenas de cinco cifras, conservando ceros iniciales (por ejemplo, `01381`). En la consulta pública, las familias ingresan las cuatro cifras impresas en su boleto. La importación CSV reconoce encabezados en español o inglés, columnas reordenadas, comas o punto y coma, y archivos UTF-8 o comunes de Excel.

En **Administración > Configuración** se indican la fecha y los requisitos de entrega, avisos y restricciones. **Imprimir expediente / Guardar como PDF** genera la relación de ganadores y participantes, las condiciones y una constancia individual de recepción con espacios para firmas.

Ejecuta `npm test` para las pruebas de autenticación, privacidad pública y control de escrituras concurrentes.
