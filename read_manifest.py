import zipfile
z = zipfile.ZipFile('MacGuard.apk')
manifest = z.read('AndroidManifest.xml').decode('utf-16')
print(manifest)