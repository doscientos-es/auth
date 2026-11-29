# Releases

Los paquetes `@doscientos/auth-core` y `@doscientos/auth-supabase` comparten versión. La publicación automática está desactivada hasta completar estos pasos y autorizarla expresamente:

1. Despliega `doscientos-es/actions/npm-auto-release/workspace` y sustituye `workspace-release-v1` en el workflow por el SHA inmutable desplegado. La referencia provisional no existe hasta publicar la acción.
2. Desde el commit de `main` con CI verde, ejecuta `pnpm quality` y genera ambos tarballs con `pnpm --dir packages/core pack` y `pnpm --dir packages/supabase pack`, en un directorio temporal. Comprueba el manifiesto del adaptador dentro del tarball: debe depender de la versión de core y no de `workspace:`.
3. Con autorización explícita y una sesión npm autorizada con 2FA, publica primero el tarball de core y, cuando su versión sea visible en npm, el del adaptador. Usa los tarballs generados por pnpm, no los directorios de los paquetes.
4. Cuando npm muestre ambos paquetes, etiqueta ese mismo commit como `v0.1.0`. Ajusta el número si se ha cambiado la versión inicial.
5. Configura [Trusted Publishing](https://docs.npmjs.com/trusted-publishers/) para ambos paquetes con organización `doscientos-es`, repositorio `auth`, workflow `release.yml` y entorno `npm-production`. Restringe el entorno a `main` y permite al bot enviar el commit y la etiqueta.
6. Solo cuando todo esté listo y se autorice publicar, activa la variable `NPM_WORKSPACE_RELEASE=enabled`. No guardes tokens npm en el repositorio.

La acción compartida genera notas para commits `feat`, `fix` y `perf` que cambian cada paquete, conserva las notas manuales de `## Unreleased`, incrementa el patch de ambos y valida los tarballs antes de publicar. Para un salto mayor o menor, cambia ambos manifiestos a la misma versión.

Si falla una publicación parcial, ejecuta manualmente el workflow mientras `main` siga en el commit preparado: solo publica paquetes ausentes. Si `main` avanzó, concilia Git y npm antes de continuar; no muevas la etiqueta ni rebobines la rama. Una etiqueta no confirma una publicación en npm.