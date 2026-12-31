import csv, io, json, sys, tarfile, zipfile
with tarfile.open(sys.argv[1]) as archive:
    for f in archive:
        if f.isfile() and f.name.endswith('.geojson'):
            x=json.load(archive.extractfile(f))
            p=x['properties']
            print(json.dumps([f.name.split('/')[2],p['uuid'],p['name'],x['geometry']['coordinates'],[],None,(p.get('location') or {}).get('name','')]))
with zipfile.ZipFile(sys.argv[2]) as archive:
    for file in ['sites-osm.csv','sites-osm-world.csv','sites-inland.csv','sites-osm-states.csv']:
        for x in csv.DictReader(io.TextIOWrapper(archive.open(file))):
            if x['type']=='dive_site' or file=='sites-inland.csv' or x['type']=='wreck' and x['depth_ft'] and 0<float(x['depth_ft'])<=150:
                print(json.dumps(['thermo',x['source_id'],x['name'],[float(x['lon']),float(x['lat'])],x['other_names'].split('; '),None,x['region']]))
with zipfile.ZipFile(sys.argv[3]) as archive:
    for line in io.TextIOWrapper(archive.open('cities5000.txt')):
        f=line.split('\t')
        print(json.dumps(['town',f[8],f[1],[float(f[5]),float(f[4])],int(f[14])]))
