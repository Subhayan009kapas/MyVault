# Marks app as a Python package 


from fastapi import FastAPI
app=FastAPI()

@app.get('/')
def home():
    return{
         "message": "Welcome to MyVault API"
    }

